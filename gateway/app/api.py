import asyncio
import re
from contextlib import AsyncExitStack
from secrets import compare_digest
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import JSONResponse

from .config import API
from .dav import Dav, dav_url
from .downloads import Downloads
from .errors import Problem
from .file_actions import FileActions, item_path, permit
from .file_history import FileHistory
from .schemas import (
    CreateFolder, CreateShare, CurrentUser, Dashboard, FileActionResult, FileListing, FileNode, FileVersion,
    LoginPoll, LoginStart, Logout, Quota, RestoreTrash, RestoreVersion, ServerStatus, SetFavorite, Share, ShareId,
    TransferFile, TrashItem, UpdateShare, UploadLimits, VersionedFile,
)
from .sessions import Flow, Session, key
from .shares import Shares
from .uploads import Uploads

SESSION_COOKIE = "__Secure-nexora_session"
FLOW_COOKIE = "__Secure-nexora_flow"
SESSION_PATH = API + "/"
FLOW_PATH = API + "/auth/"
COOKIE_FLAGS = {"secure": True, "httponly": True, "samesite": "lax"}
router = APIRouter(prefix=API)
FilePath = Annotated[str, Query(max_length=2048)]


def require_origin(request: Request) -> str:
    origin = request.state.origin
    if request.headers.get("origin") != origin:
        raise Problem(403, "origin_not_allowed")
    return origin


def require_csrf(request: Request, expected: str) -> None:
    token = request.headers.get("x-csrf-token", "")
    if len(token) != len(expected) or not compare_digest(token.encode(), expected.encode()):
        raise Problem(403, "csrf_invalid")


async def authenticated(request: Request) -> Session:
    token = request.cookies.get(SESSION_COOKIE, "")
    lookup = key(token)
    session = request.app.state.store.sessions.get(lookup)
    if not session or session.origin != request.state.origin or session.expires_at <= monotonic():
        raise Problem(401, "session_invalid")
    request.state.session_key = lookup
    return session


Account = Annotated[Session, Depends(authenticated)]


async def writable(request: Request, session: Account) -> Session:
    require_origin(request)
    require_csrf(request, session.csrf)
    return session


WritableAccount = Annotated[Session, Depends(writable)]


async def file_writer(request: Request, session: WritableAccount):
    slot = request.app.state.file_write_slots
    if slot.locked():
        raise Problem(429, "transfer_busy", 5)
    now = monotonic()
    writes = session.file_writes
    while writes and writes[0] <= now - 60:
        writes.popleft()
    if len(writes) >= 60:
        raise Problem(429, "file_rate_limited", 60)
    writes.append(now)
    async with slot:
        yield session


FileWriter = Annotated[Session, Depends(file_writer)]


async def download_stack():
    async with AsyncExitStack() as stack:
        yield stack


def login_flow(request: Request, origin: str) -> Flow | None:
    flow = request.app.state.store.flows.get(key(request.cookies.get(FLOW_COOKIE, "")))
    if not flow or flow.origin != origin:
        return None
    require_csrf(request, flow.csrf)
    return flow


@router.post("/auth/login/start")
async def login_start(request: Request, response: Response) -> LoginStart:
    origin = require_origin(request)
    store = request.app.state.store
    settings = request.app.state.settings
    old_session = store.sessions.get(key(request.cookies.get(SESSION_COOKIE, "")))
    if old_session and old_session.expires_at > monotonic():
        raise Problem(409, "already_authenticated")
    store.permit_start(request.client.host if request.client else "unknown", monotonic())
    old_flow = store.flows.get(key(request.cookies.get(FLOW_COOKIE, "")))
    if old_flow and old_flow.origin == origin:
        old_flow.cancelled = True
    login_url, poll_path, poll_token = await request.app.state.upstream.start_login(origin)
    flow = Flow(origin, poll_path, poll_token, monotonic() + settings.flow_seconds)
    flow_id = store.create_flow(flow)
    response.set_cookie(FLOW_COOKIE, flow_id, max_age=settings.flow_seconds, path=FLOW_PATH, **COOKIE_FLAGS)
    return LoginStart(login_url=login_url, csrf_token=flow.csrf, expires_in=settings.flow_seconds, poll_after=settings.poll_seconds)


@router.post("/auth/login/poll")
async def login_poll(request: Request, response: Response) -> LoginPoll:
    origin = require_origin(request)
    flow = login_flow(request, origin)
    now = monotonic()
    if not flow or flow.expires_at <= now:
        response.delete_cookie(FLOW_COOKIE, path=FLOW_PATH, **COOKIE_FLAGS)
        return LoginPoll(state="expired")
    if flow.cancelled:
        return LoginPoll(state="cancelled")
    settings = request.app.state.settings
    if flow.busy or now < flow.next_poll:
        raise Problem(429, "poll_rate_limited", settings.poll_seconds)
    flow.busy = True
    flow.next_poll = now + settings.poll_seconds
    upstream = request.app.state.upstream
    try:
        credential = await upstream.poll_login(flow)
        if credential is None:
            return LoginPoll(state="cancelled" if flow.cancelled else "pending")
        try:
            profile = await upstream.profile(credential)
            if flow.cancelled or flow.expires_at <= monotonic():
                await upstream.revoke(credential)
                return LoginPoll(state="cancelled" if flow.cancelled else "expired")
            session = Session(origin, credential, profile, monotonic() + settings.session_seconds)
            session_id = request.app.state.store.create_session(session)
        except Problem:
            await upstream.revoke(credential)
            raise
        finally:
            request.app.state.store.flows.pop(key(request.cookies.get(FLOW_COOKIE, "")), None)
    finally:
        flow.busy = False
    response.delete_cookie(FLOW_COOKIE, path=FLOW_PATH, **COOKIE_FLAGS)
    response.set_cookie(SESSION_COOKIE, session_id, max_age=settings.session_seconds, path=SESSION_PATH, **COOKIE_FLAGS)
    return LoginPoll(state="authorized", session=session.current())


@router.post("/auth/login/cancel")
async def login_cancel(request: Request, response: Response) -> LoginPoll:
    origin = require_origin(request)
    flow = login_flow(request, origin)
    if flow:
        flow.cancelled = True
    response.delete_cookie(FLOW_COOKIE, path=FLOW_PATH, **COOKIE_FLAGS)
    return LoginPoll(state="cancelled")


@router.get("/auth/me")
async def current_user(request: Request, session: Account) -> CurrentUser:
    profile = await request.app.state.upstream.profile(session.credential)
    if profile.id != session.profile.id:
        raise Problem(401, "session_invalid")
    session.profile = profile
    return session.current()


@router.post("/auth/logout")
async def logout(request: Request, response: Response, session: Account) -> Logout:
    require_origin(request)
    require_csrf(request, session.csrf)
    request.app.state.store.sessions.pop(request.state.session_key, None)
    response.delete_cookie(SESSION_COOKIE, path=SESSION_PATH, **COOKIE_FLAGS)
    return Logout(revoked=await request.app.state.upstream.revoke(session.credential))


@router.get("/auth/avatar", response_class=Response)
async def avatar(request: Request, session: Account) -> Response:
    body, mime = await request.app.state.upstream.avatar(session.profile, session.credential)
    return Response(body, media_type=mime)


@router.get("/files")
async def files(request: Request, session: Account, path: FilePath = "") -> FileListing:
    return await Dav(request.app.state.upstream).listing(session, path)


@router.get("/files/metadata")
async def metadata(request: Request, session: Account, path: FilePath = "") -> FileNode:
    return await Dav(request.app.state.upstream).metadata(session, path)


@router.get("/favorites")
async def favorites(request: Request, session: Account) -> list[FileNode]:
    return await Dav(request.app.state.upstream).favorites(session)


@router.get("/files/search")
async def search(request: Request, session: Account, q: Annotated[str, Query(min_length=2, max_length=120)]) -> list[FileNode]:
    term = q.strip()
    if len(term) < 2 or any(ord(char) < 32 or 0xD800 <= ord(char) <= 0xDFFF for char in term):
        raise Problem(400, "invalid_search")
    return await Dav(request.app.state.upstream).search(session, term)


@router.get("/files/recent")
async def recent(request: Request, session: Account) -> list[FileNode]:
    return await Dav(request.app.state.upstream).search(session, None)


PREVIEW_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"}
PREVIEW_TEXT_TYPES = {"text/plain", "text/markdown", "text/csv", "application/json"}


@router.get("/files/preview", response_class=Response)
async def preview_file(request: Request, session: Account, path: FilePath) -> Response:
    parts = item_path(path)
    upstream = request.app.state.upstream
    file = await Dav(upstream).metadata(session, path)
    permit(file, "G")
    if file.hide_download:
        raise Problem(403, "file_forbidden")
    mime = (file.mime_type or "").partition(";")[0].strip().lower()
    limit = (512 if mime in PREVIEW_TEXT_TYPES else 8192) * 1024
    if file.is_folder or mime not in PREVIEW_IMAGE_TYPES | PREVIEW_TEXT_TYPES or (file.size or 0) > limit:
        raise Problem(415, "preview_unavailable")
    try:
        _, body, actual = await upstream.request(
            "GET", dav_url(session.profile.id, parts), credential=session.credential, limit=limit,
        )
    except Problem as error:
        if error.code == "upstream_response_too_large":
            raise Problem(415, "preview_unavailable") from None
        raise
    actual = actual.partition(";")[0].strip().lower()
    if mime in PREVIEW_IMAGE_TYPES and actual not in PREVIEW_IMAGE_TYPES | {"application/octet-stream"}:
        raise Problem(415, "preview_unavailable")
    if mime in PREVIEW_TEXT_TYPES:
        return JSONResponse({"text": body.decode("utf-8-sig", errors="replace")})
    return Response(body, media_type=mime, headers={"Content-Security-Policy": "default-src 'none'; sandbox"})


@router.get("/trash")
async def trash(request: Request, session: Account) -> list[TrashItem]:
    return await FileHistory(request.app.state.upstream).trash(session)


@router.post("/trash/restore")
async def restore_trash(request: Request, session: FileWriter, body: RestoreTrash) -> FileActionResult:
    await FileHistory(request.app.state.upstream).restore_trash(session, body.id)
    return FileActionResult()


@router.get("/files/versions")
async def versions(request: Request, session: Account, path: FilePath) -> list[FileVersion]:
    return await FileHistory(request.app.state.upstream).versions(session, path)


@router.post("/files/versions/restore")
async def restore_version(request: Request, session: FileWriter, body: RestoreVersion) -> FileActionResult:
    await FileHistory(request.app.state.upstream).restore_version(session, body.path, body.version)
    return FileActionResult()


@router.get("/files/versions/download", response_class=Response)
async def download_version(
    request: Request, session: Account, stack: Annotated[AsyncExitStack, Depends(download_stack)], path: FilePath,
    version: Annotated[str, Query(pattern=r"^[0-9]{1,12}$")],
) -> Response:
    return await Downloads(request.app.state.upstream).version(
        stack, session, path, version, request.headers.get("range"),
    )


@router.get("/shares")
async def shares(
    request: Request, session: Account, incoming: bool = False,
    path: Annotated[str | None, Query(max_length=2048)] = None,
) -> list[Share]:
    return await Shares(request.app.state.upstream).shares(session, incoming, path)


@router.post("/shares/create")
async def create_share(request: Request, session: FileWriter, body: CreateShare) -> FileActionResult:
    await Shares(request.app.state.upstream).create(session, body)
    return FileActionResult()


@router.post("/shares/update")
async def update_share(request: Request, session: FileWriter, body: UpdateShare) -> FileActionResult:
    await Shares(request.app.state.upstream).change(session, body.id, body.writable)
    return FileActionResult()


@router.post("/shares/revoke")
async def revoke_share(request: Request, session: FileWriter, body: ShareId) -> FileActionResult:
    await Shares(request.app.state.upstream).change(session, body.id, None)
    return FileActionResult()


@router.post("/files/mkdir")
async def create_folder(request: Request, session: FileWriter, body: CreateFolder) -> FileActionResult:
    await FileActions(request.app.state.upstream).mkdir(session, body.path, body.ensure)
    return FileActionResult()


@router.post("/files/transfer")
async def transfer_file(request: Request, session: FileWriter, body: TransferFile) -> FileActionResult:
    await FileActions(request.app.state.upstream).transfer(
        session, body.operation, body.path, body.destination, body.source_etag,
    )
    return FileActionResult()


@router.post("/files/delete")
async def delete_file(request: Request, session: FileWriter, body: VersionedFile) -> FileActionResult:
    await FileActions(request.app.state.upstream).delete(session, body.path, body.source_etag)
    return FileActionResult()


@router.post("/files/favorite")
async def set_favorite(request: Request, session: FileWriter, body: SetFavorite) -> FileActionResult:
    await FileActions(request.app.state.upstream).favorite(session, body.path, body.favorite)
    return FileActionResult()


@router.get("/files/download", response_class=Response)
async def download_file(
    request: Request, session: Account, stack: Annotated[AsyncExitStack, Depends(download_stack)], path: FilePath,
) -> Response:
    return await Downloads(request.app.state.upstream).open(stack, session, path, request.headers.get("range"))


@router.get("/uploads/limits")
async def upload_limits(request: Request, _session: Account) -> UploadLimits:
    settings = request.app.state.settings
    return UploadLimits(max_bytes=settings.upload_max_bytes, threshold_bytes=settings.upload_threshold_bytes,
                        chunking=settings.upload_chunking)


@router.put("/uploads/file")
async def upload_file(request: Request, session: WritableAccount, path: FilePath) -> FileActionResult:
    declared = request.headers.get("content-length", "")
    if not re.fullmatch(r"[0-9]{1,12}", declared):
        raise Problem(411, "upload_length_required")
    if request.headers.get("content-encoding", "identity").lower() != "identity":
        raise Problem(415, "upload_encoding_unsupported")
    slot = request.app.state.upload_slots
    if slot.locked():
        raise Problem(429, "transfer_busy", 5)

    def session_valid() -> bool:
        return session.expires_at > monotonic() and (
            request.app.state.store.sessions.get(request.state.session_key) is session
        )

    async with slot:
        await Uploads(request.app.state.upstream).save(
            session, path, int(declared), request.headers.get("if-match"), request.stream(), session_valid,
        )
    return FileActionResult()


@router.get("/storage/quota")
async def quota(request: Request, session: Account) -> Quota:
    return await Dav(request.app.state.upstream).quota(session)


@router.get("/dashboard")
async def dashboard(request: Request, session: Account) -> Dashboard:
    dav = Dav(request.app.state.upstream)
    listing, storage = await asyncio.gather(dav.listing(session, ""), dav.quota(session))
    recent = sorted(
        (file for file in listing.files if file.modified and not file.is_folder),
        key=lambda file: file.modified or "", reverse=True,
    )
    favorites = [file for file in listing.files if file.favorite is True]
    return Dashboard(quota=storage, root_count=len(listing.files), root_favorites=favorites[:4], recent=recent[:8])


@router.get("/server/status")
async def server_status(request: Request) -> ServerStatus:
    return await request.app.state.upstream.status()
