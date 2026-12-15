import asyncio
from collections.abc import AsyncIterable, Callable
from urllib.parse import quote
from uuid import uuid4

import httpx
from starlette.requests import ClientDisconnect

from .dav import dav_url
from .errors import Problem
from .file_actions import STRONG_ETAG, TRANSFER_TIMEOUT, FileActions, item_path, permit
from .sessions import Session

UPLOAD_DEADLINE = 3600
UPLOAD_IO = httpx.Timeout(120, connect=5, pool=5)


class Uploads(FileActions):
    async def save(
        self, session: Session, path: str, length: int, match: str | None, source: AsyncIterable[bytes],
        session_valid: Callable[[], bool],
    ):
        parts = item_path(path)
        settings = self.upstream.settings
        if length < 0 or length > settings.upload_max_bytes:
            raise Problem(413, "upload_too_large")
        chunked = length >= settings.upload_threshold_bytes
        if chunked and not settings.upload_chunking:
            raise Problem(501, "chunking_unavailable")
        if match is not None and not STRONG_ETAG.fullmatch(match):
            raise Problem(400, "invalid_etag")

        existing = await self.existing(session, path)
        if match is None:
            if existing:
                raise Problem(412, "file_conflict")
            await self.folder(session, parts[:-1], "C")
        else:
            if existing is None or existing.is_folder or existing.etag != match:
                raise Problem(412, "file_conflict")
            permit(existing, "W")
            if chunked:
                raise Problem(501, "chunk_replace_unavailable")

        target = dav_url(session.profile.id, parts)
        try:
            async with asyncio.timeout(UPLOAD_DEADLINE):
                content = checked_body(source, length, session_valid)
                if chunked:
                    await self.chunked(session, target, length, content, session_valid)
                else:
                    headers = {
                        "Content-Type": "application/octet-stream",
                        "Content-Length": str(length),
                        ("If-Match" if match else "If-None-Match"): match or "*",
                    }
                    await self.upstream.request(
                        "PUT", target, credential=session.credential, headers=headers,
                        content=content, accepted=(201, 204), deadline=UPLOAD_DEADLINE, timeout=UPLOAD_IO,
                    )
        except ClientDisconnect:
            raise Problem(499, "upload_cancelled") from None
        except TimeoutError:
            raise Problem(504, "upstream_timeout") from None

    async def chunked(
        self, session: Session, target: str, length: int, source: AsyncIterable[bytes], session_valid: Callable[[], bool],
    ):
        directory = "/remote.php/dav/uploads/" + quote(session.profile.id, safe="") + "/nexora-" + uuid4().hex
        destination = self.upstream.settings.upstream + target
        headers = {"Destination": destination, "OC-Total-Length": str(length)}
        credential = session.credential
        status, _, _ = await self.upstream.request(
            "MKCOL", directory, credential=credential, headers={"Destination": destination}, accepted=(201, 404, 405, 501),
        )
        if status != 201:
            raise Problem(501, "chunking_unavailable")
        assembled = False
        try:
            chunk_size = self.upstream.settings.upload_chunk_bytes
            index = 0
            async for chunk in bounded_chunks(source, chunk_size):
                index += 1
                await self.upstream.request(
                    "PUT", f"{directory}/{index:05d}", credential=credential, accepted=(201, 204),
                    headers={**headers, "Content-Type": "application/octet-stream"},
                    content=chunk, deadline=TRANSFER_TIMEOUT, timeout=UPLOAD_IO,
                )
            if not session_valid():
                raise Problem(401, "session_invalid")
            await self.upstream.request(
                "MOVE", directory + "/.file", credential=credential, accepted=(201, 204),
                headers={**headers, "Overwrite": "F"}, deadline=TRANSFER_TIMEOUT, timeout=TRANSFER_TIMEOUT,
            )
            assembled = True
        finally:
            if not assembled:
                try:
                    await self.upstream.request("DELETE", directory, credential=credential, accepted=(204, 404))
                except Problem:
                    # Nextcloud expires abandoned upload collections automatically.
                    pass


async def checked_body(source: AsyncIterable[bytes], length: int, session_valid: Callable[[], bool]):
    remaining = length
    async for block in source:
        if not session_valid():
            raise Problem(401, "session_invalid")
        if len(block) > remaining:
            raise Problem(400, "invalid_upload_length")
        remaining -= len(block)
        if block:
            yield block
    if remaining:
        raise Problem(400, "invalid_upload_length")


async def bounded_chunks(source: AsyncIterable[bytes], size: int):
    chunk = bytearray()
    async for block in source:
        offset = 0
        while offset < len(block):
            end = min(offset + size - len(chunk), len(block))
            chunk.extend(memoryview(block)[offset:end])
            offset = end
            if len(chunk) == size:
                payload = bytes(chunk)
                chunk.clear()
                yield payload
    if chunk:
        yield bytes(chunk)
