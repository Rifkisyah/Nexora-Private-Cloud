from datetime import datetime, timezone
from urllib.parse import quote

from .dav import DAV, NC, NAMESPACES, parse_multistatus, positive, text
from .errors import Problem
from .file_actions import FileActions, item_path, permit
from .schemas import FileVersion, TrashItem
from .sessions import Session

TRASH_PROPS = "<d:resourcetype/><nc:trashbin-filename/><nc:trashbin-original-location/><nc:trashbin-deletion-time/>"
VERSION_PROPS = "<d:getcontentlength/><nc:version-label/>"


def timestamp(value: str | None) -> str | None:
    seconds = positive(value)
    if seconds is None or seconds > 253402300799:
        return None
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat()


class FileHistory(FileActions):
    @staticmethod
    def url(session: Session, collection: str, *paths: str) -> str:
        return f"/remote.php/dav/{collection}/" + "/".join(
            quote(part, safe="") for part in (session.profile.id, *paths)
        )

    async def history_entries(self, session: Session, collection: str, path: tuple[str, ...], props: str):
        status, body, _ = await self.upstream.request(
            "PROPFIND", self.url(session, collection, *path), credential=session.credential,
            accepted=(207, 404, 405, 501), limit=4 * 1024 * 1024,
            headers={"Depth": "1", "Content-Type": "application/xml; charset=utf-8"},
            content=f"<d:propfind {NAMESPACES}><d:prop>{props}</d:prop></d:propfind>",
        )
        if status != 207:
            raise Problem(404, f"{collection}_unavailable")
        entries = parse_multistatus(body, self.upstream.settings.upstream, session.profile.id, collection)
        return [(key[-1], data) for key, data in entries.items() if len(key) == len(path) + 1 and key[:-1] == path]

    async def move_to_restore(self, session: Session, collection: str, path: tuple[str, ...], destination: tuple[str, ...]):
        await self.upstream.request(
            "MOVE", self.url(session, collection, *path), credential=session.credential,
            accepted=(201, 204),
            headers={"Destination": self.upstream.settings.upstream + self.url(session, collection, *destination)},
        )

    async def trash(self, session: Session) -> list[TrashItem]:
        entries = await self.history_entries(session, "trashbin", ("trash",), TRASH_PROPS)
        items = []
        for item, props in entries:
            kind = props.get(DAV + "resourcetype")
            items.append(TrashItem(
                id=item, name=text(props, NC + "trashbin-filename") or item,
                original_location=text(props, NC + "trashbin-original-location"),
                deleted=timestamp(text(props, NC + "trashbin-deletion-time")),
                is_folder=kind is not None and kind.find(DAV + "collection") is not None,
            ))
        return sorted(items, key=lambda item: item.deleted or "", reverse=True)

    async def restore_trash(self, session: Session, item: str):
        if len(item_path(item)) != 1:
            raise Problem(400, "invalid_file_path")
        await self.move_to_restore(session, "trashbin", ("trash", item), ("restore", item))

    async def version_file(self, session: Session, path: str, permission: str):
        item_path(path)
        file = await self.metadata(session, path)
        permit(file, permission)
        if file.is_folder or not file.id or not file.id.isascii() or not file.id.isdecimal():
            raise Problem(404, "versions_unavailable")
        if file.hide_download and permission == "G":
            raise Problem(403, "file_forbidden")
        return file

    async def versions(self, session: Session, path: str) -> list[FileVersion]:
        file = await self.version_file(session, path, "G")
        entries = await self.history_entries(session, "versions", ("versions", file.id), VERSION_PROPS)
        versions = []
        for version, props in entries:
            date = timestamp(version)
            if date and date != file.modified:
                versions.append(FileVersion(
                    id=version, modified=date, size=positive(text(props, DAV + "getcontentlength")),
                    label=text(props, NC + "version-label"),
                ))
        return sorted(versions, key=lambda version: version.modified, reverse=True)

    async def restore_version(self, session: Session, path: str, version: str):
        if not version.isascii() or not version.isdecimal() or not timestamp(version):
            raise Problem(400, "invalid_file_path")
        file = await self.version_file(session, path, "W")
        if timestamp(version) == file.modified:
            raise Problem(409, "source_changed")
        await self.move_to_restore(session, "versions", ("versions", file.id, version), ("restore", version))
