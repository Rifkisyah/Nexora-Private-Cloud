import re
from xml.etree.ElementTree import Element

from .dav import Dav, NAMESPACES, OC, dav_url, parse_multistatus, segments
from .errors import Problem
from .schemas import FileNode
from .sessions import Session

TRANSFER_TIMEOUT = 240
STRONG_ETAG = re.compile(r'"[\x21\x23-\x7e]{1,200}"')


def item_path(path: str) -> tuple[str, ...]:
    parts = segments(path)
    if not parts or len(path) > 2048 or any(len(part.encode("utf-8")) > 255 for part in parts):
        raise Problem(400, "invalid_file_path")
    return parts


def permit(node: FileNode, permission: str) -> None:
    if permission not in (node.permissions or ""):
        raise Problem(403, "file_forbidden")


class FileActions(Dav):
    async def source(self, session: Session, path: str, expected: str | None) -> FileNode:
        if expected is not None and not STRONG_ETAG.fullmatch(expected):
            raise Problem(400, "invalid_etag")
        if expected is None:
            return await self.metadata(session, path)
        node = await self.existing(session, path)
        if node is None or node.etag != expected:
            raise Problem(412, "source_changed")
        return node

    async def existing(self, session: Session, path: str) -> FileNode | None:
        try:
            return await self.metadata(session, path)
        except Problem as error:
            if error.status != 404:
                raise
            return None

    async def folder(self, session: Session, path: tuple[str, ...], permission: str) -> None:
        node = await self.metadata(session, "/".join(path))
        if not node.is_folder:
            raise Problem(409, "destination_unavailable")
        permit(node, permission)

    async def mkdir(self, session: Session, path: str, ensure: bool) -> None:
        parts = item_path(path)
        existing = await self.existing(session, path)
        if existing:
            if ensure and existing.is_folder:
                return
            raise Problem(412, "file_conflict")
        await self.folder(session, parts[:-1], "K")
        status, _, _ = await self.upstream.request(
            "MKCOL", dav_url(session.profile.id, parts), credential=session.credential,
            accepted=(201, 405),
        )
        if status == 405:
            existing = await self.existing(session, path)
            if existing:
                if ensure and existing.is_folder:
                    return
                raise Problem(412, "file_conflict")
            raise Problem(405, "folder_creation_unavailable")

    async def transfer(
        self, session: Session, operation: str, path: str, destination: str, expected: str | None = None,
    ) -> None:
        source, target = item_path(path), item_path(destination)
        if source == target or target[:len(source)] == source:
            raise Problem(400, "invalid_destination")
        node = await self.source(session, path, expected)
        copy = operation == "copy"
        rename = source[:-1] == target[:-1]
        permit(node, "G" if copy else "N" if rename else "V")
        if (copy and node.hide_download) or (not copy and node.is_mount_root):
            raise Problem(403, "file_forbidden")
        if copy or not rename:
            await self.folder(session, target[:-1], "K" if node.is_folder else "C")
        headers = {
            "Destination": self.upstream.settings.upstream + dav_url(session.profile.id, target),
            "Overwrite": "F",
        }
        if expected is not None:
            headers["If-Match"] = expected
        status, _, _ = await self.upstream.request(
            "COPY" if copy else "MOVE", dav_url(session.profile.id, source), credential=session.credential,
            accepted=(201, 204, 412), deadline=TRANSFER_TIMEOUT, timeout=TRANSFER_TIMEOUT, headers=headers,
        )
        if status == 412:
            if expected is not None:
                await self.source(session, path, expected)
            try:
                occupied = await self.existing(session, destination)
            except Problem as error:
                if error.status != 403:
                    raise
                occupied = None
            if occupied:
                raise Problem(412, "destination_conflict")
            raise Problem(412, "file_conflict")

    async def delete(self, session: Session, path: str, expected: str | None = None) -> None:
        parts = item_path(path)
        node = await self.source(session, path, expected)
        permit(node, "D")
        if node.is_mount_root:
            raise Problem(403, "file_forbidden")
        status, _, _ = await self.upstream.request(
            "DELETE", dav_url(session.profile.id, parts), credential=session.credential,
            accepted=(204, 412), deadline=TRANSFER_TIMEOUT, timeout=TRANSFER_TIMEOUT,
            headers={"If-Match": expected} if expected is not None else {},
        )
        if status == 412:
            raise Problem(412, "source_changed" if expected is not None else "file_conflict")

    async def favorite(self, session: Session, path: str, favorite: bool) -> None:
        parts = item_path(path)
        permit(await self.metadata(session, path), "G")
        xml = (f'<d:propertyupdate {NAMESPACES}><d:set><d:prop>'
               f'<oc:favorite>{int(favorite)}</oc:favorite></d:prop></d:set></d:propertyupdate>')
        _, body, _ = await self.upstream.request(
            "PROPPATCH", dav_url(session.profile.id, parts), credential=session.credential, accepted=(207,),
            headers={"Content-Type": "application/xml; charset=utf-8"}, content=xml,
        )
        changes = parse_multistatus(body, self.upstream.settings.upstream, session.profile.id)
        properties: dict[str, Element] = changes.get(parts, {})
        if OC + "favorite" not in properties:
            raise Problem(502, "favorite_not_saved")
