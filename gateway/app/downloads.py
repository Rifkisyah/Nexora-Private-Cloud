import re
from contextlib import AsyncExitStack
from urllib.parse import quote

import httpx
from starlette.responses import StreamingResponse

from .dav import dav_url
from .errors import Problem
from .file_actions import FileActions, item_path, permit
from .file_history import FileHistory, timestamp
from .sessions import Session

RANGE = re.compile(r"bytes=(?:[0-9]{1,16}-[0-9]{0,16}|-[0-9]{1,16})")


class Downloads(FileActions):
    async def open(self, stack: AsyncExitStack, session: Session, path: str, byte_range: str | None):
        parts = item_path(path)
        node = await self.metadata(session, path)
        permit(node, "G")
        if node.hide_download:
            raise Problem(403, "file_forbidden")
        name = node.name + (".zip" if node.is_folder else "")
        return await self.stream(stack, session, dav_url(session.profile.id, parts), name, byte_range, node.is_folder)

    async def version(self, stack: AsyncExitStack, session: Session, path: str, version: str, byte_range: str | None):
        if not version.isascii() or not version.isdecimal() or not timestamp(version):
            raise Problem(400, "invalid_file_path")
        history = FileHistory(self.upstream)
        file = await history.version_file(session, path, "G")
        if timestamp(version) == file.modified:
            return await self.open(stack, session, path, byte_range)
        target = history.url(session, "versions", "versions", file.id, version)
        return await self.stream(stack, session, target, item_path(path)[-1], byte_range, False)

    async def stream(self, stack: AsyncExitStack, session: Session, url: str, name: str, byte_range: str | None, folder: bool):
        headers = {"Accept": "application/zip" if folder else "*/*"}
        if byte_range and not folder:
            if not RANGE.fullmatch(byte_range):
                raise Problem(416, "range_not_satisfiable")
            headers["Range"] = byte_range
        credential = session.credential
        try:
            response = await stack.enter_async_context(self.upstream.client.stream(
                "GET", url,
                auth=(credential.login_name, credential.app_password), headers=headers,
                timeout=httpx.Timeout(240, connect=5, pool=5),
            ))
        except httpx.TimeoutException:
            raise Problem(504, "upstream_timeout") from None
        except httpx.RequestError:
            raise Problem(503, "server_unavailable") from None
        if response.status_code not in (200, 206):
            if folder and response.status_code in (405, 406, 501):
                raise Problem(501, "folder_download_unavailable")
            self.upstream.raise_status(response.status_code, True)

        mime = response.headers.get("content-type", "").partition(";")[0].lower().strip()
        if folder and mime not in ("application/zip", "application/x-zip-compressed"):
            raise Problem(501, "folder_download_unavailable")
        if response.headers.get("content-encoding", "identity").lower() != "identity":
            raise Problem(502, "upstream_response_invalid")
        output = {
            "Content-Disposition": "attachment; filename*=UTF-8''" + quote(name, safe=""),
            "Content-Security-Policy": "default-src 'none'; sandbox",
        }
        for header in ("Content-Length", "Content-Range", "Accept-Ranges"):
            if header in response.headers:
                output[header] = response.headers[header]
        return StreamingResponse(
            response.aiter_bytes(), status_code=response.status_code, headers=output,
            media_type="application/zip" if folder else "application/octet-stream",
        )
