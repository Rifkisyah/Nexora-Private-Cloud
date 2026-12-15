import asyncio
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from .api import COOKIE_FLAGS, SESSION_COOKIE, SESSION_PATH, router
from .accounts import router as accounts_router
from .collaboration_api import router as collaboration_router
from .config import API, APP_PREFIX, Settings
from .errors import Problem
from .nextcloud import Nextcloud
from .sessions import SessionStore


async def expire_sessions(store: SessionStore, upstream: Nextcloud):
    while True:
        await asyncio.sleep(15)
        await asyncio.gather(*(upstream.revoke(credential) for credential in store.expired_sessions(4)))


def create_app(settings: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None) -> FastAPI:
    settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.upstream = Nextcloud(settings, transport)
        app.state.store = SessionStore()
        app.state.upload_slots = asyncio.Semaphore(2)
        app.state.file_write_slots = asyncio.Semaphore(4)
        app.state.collaboration_lock = asyncio.Lock()
        reaper = asyncio.create_task(expire_sessions(app.state.store, app.state.upstream))
        try:
            yield
        finally:
            reaper.cancel()
            with suppress(asyncio.CancelledError):
                await reaper
            await app.state.upstream.client.aclose()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)
    app.state.settings = settings

    @app.middleware("http")
    async def gateway_headers(request: Request, call_next):
        request.state.origin = "https://" + request.headers.get("host", "")
        if request.url.path != "/healthz" and request.state.origin not in settings.origins:
            return JSONResponse({"error": {"code": "origin_not_allowed"}}, status_code=400)
        response = await call_next(request)
        lookup = getattr(request.state, "session_key", None)
        if (lookup and response.status_code < 400 and request.url.path != API + "/auth/logout"
                and lookup not in app.state.store.sessions):
            response = await handle_problem(request, Problem(401, "session_invalid"))
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path == API or request.url.path.startswith(API + "/"):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.exception_handler(Problem)
    async def handle_problem(request: Request, error: Problem):
        response = JSONResponse({"error": {"code": error.code}}, status_code=error.status)
        if error.retry_after:
            response.headers["Retry-After"] = str(error.retry_after)
        if error.status == 401:
            if lookup := getattr(request.state, "session_key", None):
                request.app.state.store.sessions.pop(lookup, None)
            response.delete_cookie(SESSION_COOKIE, path=SESSION_PATH, **COOKIE_FLAGS)
        return response

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, _error: RequestValidationError):
        return JSONResponse({"error": {"code": "invalid_request"}}, status_code=422)

    @app.exception_handler(HTTPException)
    async def handle_http_error(_request: Request, error: HTTPException):
        code = {404: "endpoint_not_found", 405: "method_not_allowed"}.get(error.status_code, "http_error")
        return JSONResponse({"error": {"code": code}}, status_code=error.status_code, headers=error.headers)

    @app.get("/healthz")
    async def health():
        return {"status": "ok"}

    app.include_router(router)
    app.include_router(accounts_router)
    app.include_router(collaboration_router)

    if settings.dist:
        dist = Path(settings.dist)
        app.mount(f"{APP_PREFIX}/assets", StaticFiles(directory=dist / "assets"), name="assets")
        app.mount(f"{APP_PREFIX}/licenses", StaticFiles(directory=dist / "licenses"), name="licenses")

        @app.get(f"{APP_PREFIX}/brand.svg")
        async def logo():
            return FileResponse(dist / "brand.svg")

        @app.get(APP_PREFIX)
        async def redirect():
            return RedirectResponse(f"{APP_PREFIX}/", status_code=308)

        @app.get(f"{APP_PREFIX}/{{route:path}}")
        async def frontend(route: str):
            if route == "api" or route.startswith("api/"):
                raise Problem(404, "endpoint_not_found")
            return FileResponse(dist / "index.html", headers={
                "Cache-Control": "no-cache",
                "Referrer-Policy": "no-referrer",
                "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
            })

    return app
