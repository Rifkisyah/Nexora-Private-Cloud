import re

from .dav import number, segments
from .errors import Problem
from .file_actions import FileActions, item_path, permit
from .schemas import CreateShare, Share
from .sessions import Session

SHARES = "/ocs/v2.php/apps/files_sharing/api/v1/shares"


class Shares(FileActions):
    async def shares(self, session: Session, incoming: bool, path: str | None = None) -> list[Share]:
        params = {"shared_with_me": "true"} if incoming else {}
        if path is not None:
            item_path(path)
            params["path"] = "/" + path
        data = await self.upstream.ocs("GET", SHARES, session.credential, params=params, sharing=True)
        if not isinstance(data, list):
            raise Problem(502, "ocs_response_invalid")
        return [share for raw in data if (share := self.summary(session, raw, incoming))]

    @staticmethod
    def summary(session: Session, raw, incoming: bool) -> Share | None:
        if not isinstance(raw, dict):
            return None
        share_id = number(str(raw.get("id")))
        kind = number(str(raw.get("share_type")))
        path = raw.get("file_target" if incoming else "path")
        if not share_id or not 0 < share_id < 2**53 or kind is None or not isinstance(path, str):
            return None
        path = path.removeprefix("/")
        try:
            if not segments(path):
                return None
        except Problem:
            return None
        token = raw.get("token")
        link = "/s/" + token if kind == 3 and isinstance(token, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", token) else None
        recipient = raw.get("share_with_displayname") or raw.get("share_with")
        owner = raw.get("displayname_owner") or raw.get("uid_owner")
        return Share(
            id=share_id, kind=kind, path=path, link=link,
            recipient=recipient if kind != 3 and isinstance(recipient, str) else None,
            owner=owner if isinstance(owner, str) else None,
            writable=bool((number(str(raw.get("permissions"))) or 0) & 2),
            manageable=not incoming and raw.get("uid_owner") == session.profile.id,
        )

    async def create(self, session: Session, body: CreateShare):
        item_path(body.path)
        node = await self.metadata(session, body.path)
        permit(node, "R")
        data = {"path": "/" + body.path, "shareType": {"link": "3", "user": "0", "team": "7", "room": "10"}[body.kind], "permissions": "1"}
        if body.kind in {"user", "team", "room"}:
            if not body.recipient.strip():
                raise Problem(400, "share_rejected")
            data["shareWith"] = body.recipient.strip()
            if body.writable:
                data["permissions"] = "15" if node.is_folder else "3"
        elif body.password:
            data["password"] = body.password
        await self.upstream.ocs("POST", SHARES, session.credential, data=data, sharing=True)

    async def change(self, session: Session, share_id: int, writable: bool | None):
        route = f"{SHARES}/{share_id}"
        data = await self.upstream.ocs("GET", route, session.credential, sharing=True)
        raw = data[0] if isinstance(data, list) and len(data) == 1 else data
        share = self.summary(session, raw, False)
        if share is None or share.id != share_id or not share.manageable:
            raise Problem(403, "file_forbidden")
        if writable is None:
            await self.upstream.ocs("DELETE", route, session.credential, sharing=True)
            return
        if share.kind != 0:
            raise Problem(400, "share_rejected")
        node = await self.metadata(session, share.path)
        permissions = "1" if not writable else "15" if node.is_folder else "3"
        await self.upstream.ocs("PUT", route, session.credential, data={"permissions": permissions}, sharing=True)
