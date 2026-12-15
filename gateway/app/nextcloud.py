import asyncio
import json
import re
from urllib.parse import quote, urlsplit

import httpx

from .config import Settings, https_origin
from .errors import Problem
from .schemas import Profile, ServerStatus
from .sessions import Credential, Flow

POLL_PATHS = ("/login/v2/poll", "/index.php/login/v2/poll")
LOGIN_PATH = re.compile(r"/(?:index\.php/)?login/v2/flow/[A-Za-z0-9_-]{16,256}")


class StatelessTransport(httpx.AsyncBaseTransport):
    """Keep TCP pooling while preventing upstream cookies from crossing accounts."""

    def __init__(self, transport: httpx.AsyncBaseTransport):
        self.transport = transport

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        request.headers.pop("cookie", None)
        response = await self.transport.handle_async_request(request)
        response.headers.pop("set-cookie", None)
        return response

    async def aclose(self) -> None:
        await self.transport.aclose()


class Nextcloud:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self.settings = settings
        self.client = httpx.AsyncClient(
            base_url=settings.upstream,
            transport=StatelessTransport(transport or httpx.AsyncHTTPTransport(
                verify=settings.tls(), trust_env=False,
                limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
            )),
            trust_env=False,
            follow_redirects=False,
            timeout=httpx.Timeout(8, connect=3, pool=3),
            headers={"User-Agent": "Nexora Cloud/0.2", "Accept-Encoding": "identity"},
        )

    async def request(
        self, method: str, path: str, *, credential: Credential | None = None,
        accepted: tuple[int, ...] = (200,), limit: int = 1024 * 1024, authenticated: bool = True,
        deadline: float = 12, payload_statuses: tuple[int, ...] = (200, 207), **kwargs,
    ) -> tuple[int, bytes, str]:
        auth = (credential.login_name, credential.app_password) if credential else None
        attempts = 2 if method == "GET" else 1
        for attempt in range(attempts):
            try:
                async with asyncio.timeout(deadline):
                    async with self.client.stream(method, path, auth=auth, **kwargs) as response:
                        status = response.status_code
                        if status not in accepted:
                            self.raise_status(status, authenticated)
                        if status not in payload_statuses:
                            return status, b"", ""
                        if response.headers.get("content-encoding", "identity").lower() != "identity":
                            raise Problem(502, "upstream_response_invalid")
                        payload = bytearray()
                        async for chunk in response.aiter_bytes(chunk_size=65536):
                            payload += chunk
                            if len(payload) > limit:
                                raise Problem(502, "upstream_response_too_large")
                        return status, bytes(payload), response.headers.get("content-type", "")
            except (httpx.ConnectError, httpx.ConnectTimeout):
                if attempt + 1 >= attempts:
                    raise Problem(503, "server_unavailable") from None
            except (TimeoutError, httpx.TimeoutException):
                raise Problem(504, "upstream_timeout") from None
            except httpx.RequestError:
                raise Problem(503, "server_unavailable") from None
        raise AssertionError("Request attempts exhausted")

    @staticmethod
    def raise_status(status: int, authenticated: bool) -> None:
        if authenticated and status == 401:
            raise Problem(401, "session_invalid")
        if authenticated and status in (403, 404):
            raise Problem(status, "file_forbidden" if status == 403 else "file_not_found")
        dav_problems = {
            409: "destination_unavailable", 412: "file_conflict", 413: "upload_too_large",
            416: "range_not_satisfiable", 422: "invalid_file_path", 423: "file_locked",
            429: "transfer_busy", 507: "storage_insufficient",
        }
        if authenticated and status in dav_problems:
            raise Problem(status, dav_problems[status])
        if authenticated and status == 400:
            raise Problem(400, "invalid_file_path")
        if status == 429 or status >= 500:
            raise Problem(503, "server_unavailable")
        raise Problem(502, "upstream_response_invalid")

    @staticmethod
    def decode_json(body: bytes) -> dict:
        try:
            data = json.loads(body)
            if isinstance(data, dict):
                return data
        except (ValueError, RecursionError):
            pass
        raise Problem(502, "upstream_response_invalid")

    def validated_upstream_url(self, value: object) -> str:
        if not isinstance(value, str) or len(value) > 512 or any(c.isspace() or c == "\\" for c in value):
            raise Problem(502, "upstream_url_invalid")
        try:
            parts = urlsplit(value)
            origin = https_origin(f"{parts.scheme}://{parts.netloc}")
        except ValueError:
            raise Problem(502, "upstream_url_invalid") from None
        if origin not in self.settings.origins | {self.settings.upstream} or parts.query or parts.fragment:
            raise Problem(502, "upstream_url_invalid")
        return parts.path

    async def start_login(self, browser_origin: str) -> tuple[str, str, str]:
        _, body, _ = await self.request("POST", "/index.php/login/v2", authenticated=False)
        data = self.decode_json(body)
        login_path = self.validated_upstream_url(data.get("login"))
        poll = data.get("poll")
        if not LOGIN_PATH.fullmatch(login_path) or not isinstance(poll, dict):
            raise Problem(502, "upstream_url_invalid")
        poll_path = self.validated_upstream_url(poll.get("endpoint"))
        token = poll.get("token")
        if poll_path not in POLL_PATHS or not isinstance(token, str) or not 16 <= len(token) <= 512:
            raise Problem(502, "upstream_url_invalid")
        return browser_origin + login_path, poll_path, token

    async def poll_login(self, flow: Flow) -> Credential | None:
        status, body, _ = await self.request(
            "POST", flow.poll_path, data={"token": flow.poll_token}, accepted=(200, 404),
            authenticated=False,
        )
        if status == 404:
            return None
        data = self.decode_json(body)
        login, password = data.get("loginName"), data.get("appPassword")
        if not valid_secret_field(login) or ":" in login or not valid_secret_field(password):
            raise Problem(502, "upstream_response_invalid")
        credential = Credential(login, password)
        try:
            server = data.get("server")
            if not isinstance(server, str) or https_origin(server) not in self.settings.origins | {self.settings.upstream}:
                raise ValueError
        except ValueError:
            await self.revoke(credential)
            raise Problem(502, "upstream_url_invalid") from None
        return credential

    async def ocs(self, method: str, path: str, credential: Credential, *, params=None, data=None,
                  sharing=False, provisioning=False, **kwargs):
        client_errors = (400, 401, 403, 404, 405, 412, 422) if provisioning else (400, 403, 404) if sharing else ()
        status, body, _ = await self.request(
            method, path, credential=credential,
            headers={"OCS-APIRequest": "true", "Accept": "application/json"},
            params={"format": "json", **(params or {})}, data=data,
            accepted=(200, *client_errors), **kwargs,
        )
        if provisioning and status != 200:
            code = {
                401: "admin_confirmation_failed", 403: "admin_confirmation_failed", 412: "admin_confirmation_failed",
                404: "account_not_found", 405: "account_operation_unsupported",
            }.get(status, "account_rejected")
            raise Problem(409 if status in (401, 403, 405, 412) else status, code)
        if status != 200:
            raise Problem(status, "share_rejected" if status != 404 else "share_unavailable")
        envelope = self.decode_json(body).get("ocs")
        meta = envelope.get("meta") if isinstance(envelope, dict) else None
        if not isinstance(meta, dict):
            raise Problem(502, "ocs_response_invalid")
        code = str(meta.get("statuscode"))
        if provisioning and (meta.get("status") != "ok" or code not in {"100", "200"}):
            if code in {"401", "403", "412", "997"}:
                raise Problem(409, "admin_confirmation_failed")
            raise Problem(422, "account_rejected")
        if code in {"401", "997"}:
            raise Problem(401, "session_invalid")
        if sharing and code in {"400", "403", "404", "996", "998"}:
            raise Problem(400, "share_rejected")
        if meta.get("status") != "ok" or code not in {"100", "200"} or "data" not in envelope:
            raise Problem(502, "ocs_response_invalid")
        return envelope["data"]

    async def profile(self, credential: Credential) -> Profile:
        data = await self.ocs("GET", "/ocs/v2.php/cloud/user", credential)
        user_id = data.get("id") if isinstance(data, dict) else None
        if not valid_secret_field(user_id) or user_id in {".", ".."} or any(c in user_id for c in "/\\"):
            raise Problem(502, "ocs_response_invalid")
        display = data.get("display-name") or data.get("displayname")
        enabled = data.get("enabled")
        if enabled is False or enabled == "false":
            raise Problem(401, "session_invalid")
        email = data.get("email")
        return Profile(
            id=user_id, display_name=display if isinstance(display, str) else user_id,
            email=email if isinstance(email, str) and email else None,
            enabled=True if enabled is True or enabled == "true" else None,
            is_admin=isinstance(data.get("groups"), list) and "admin" in data["groups"],
        )

    async def revoke(self, credential: Credential) -> bool:
        try:
            await self.ocs("DELETE", "/ocs/v2.php/core/apppassword", credential)
        except Problem as exc:
            return exc.code == "session_invalid"
        return True

    async def status(self) -> ServerStatus:
        try:
            _, body, _ = await self.request("GET", "/status.php", authenticated=False)
            data = self.decode_json(body)
        except Problem:
            return ServerStatus(available=False)
        return ServerStatus(
            available=data.get("installed") is True and data.get("maintenance") is False
            and data.get("needsDbUpgrade") is False,
            version=data["versionstring"] if isinstance(data.get("versionstring"), str) else None,
        )

    async def avatar(self, user: Profile, credential: Credential) -> tuple[bytes, str]:
        status, body, mime = await self.request(
            "GET", f"/index.php/avatar/{quote(user.id, safe='')}/64",
            credential=credential, accepted=(200, 404), limit=256 * 1024,
        )
        mime = mime.partition(";")[0].strip().lower()
        if status == 404 or mime not in {"image/png", "image/jpeg", "image/webp"}:
            raise Problem(404, "avatar_unavailable")
        return body, mime


def valid_secret_field(value: object) -> bool:
    return isinstance(value, str) and 0 < len(value) <= 512 and all(ord(char) >= 32 and ord(char) != 127 for char in value)
