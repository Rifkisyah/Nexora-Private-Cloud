import json
import re
from typing import Literal

from pydantic import BaseModel, Field

from .dav import number
from .errors import Problem
from .file_actions import item_path
from .nextcloud import Nextcloud
from .sessions import Session

CIRCLES = "/ocs/v2.php/apps/circles/circles"
TALK = "/ocs/v2.php/apps/spreed/api"
DECK = "/index.php/apps/deck/api/v1.0"
DECK_OCS = "/ocs/v2.php/apps/deck/api/v1.0"
NOTICES = "/ocs/v2.php/apps/notifications/api/v2/notifications"
ACTIVITY = "/ocs/v2.php/apps/activity/api/v2/activity"
DIRECTORY = "/ocs/v2.php/apps/files_sharing/api/v1/sharees"
SLUG = r"[A-Za-z0-9_-]{1,80}"
ROLES = {1: "member", 4: "moderator", 8: "admin", 9: "owner"}
TEAM_TYPES = {"business": "Bisnis", "project": "Proyek", "study": "Tugas kelompok", "community": "Komunitas"}
TEAM_HEADER = re.compile(r"^Nexora · (Bisnis|Proyek|Tugas kelompok|Komunitas)(?: · Talk ([A-Za-z0-9_-]{1,80}))?$")


def slug(value: str) -> str:
    if not re.fullmatch(SLUG, value):
        raise Problem(400, "invalid_request")
    return value


def mapping(value) -> dict:
    return value if isinstance(value, dict) else {}


def rows(value) -> list[dict]:
    return [row for row in value if isinstance(row, dict)] if isinstance(value, list) else []


def string(value, fallback="") -> str:
    return value if isinstance(value, str) else fallback


def integer(value) -> int:
    return number(str(value)) or 0


def as_member(raw) -> dict:
    data = mapping(raw)
    return {
        "id": string(data.get("id")), "user_id": string(data.get("userId")),
        "name": string(data.get("displayName"), string(data.get("userId"))),
        "role": ROLES.get(integer(data.get("level")), "invited"),
        "local_user": data.get("local") is True and integer(data.get("userType")) == 1,
    }


def as_team(raw: dict) -> dict:
    description = string(raw.get("description"))
    header, _, details = description.partition("\n")
    match = TEAM_HEADER.fullmatch(header)
    kind = next((key for key, label in TEAM_TYPES.items() if match and label == match[1]), "general")
    return {
        "id": string(raw.get("id")), "name": string(raw.get("displayName"), string(raw.get("name"))),
        "description": details if match else description,
        "kind": kind, "role": as_member(raw.get("initiator"))["role"],
        "member_count": integer(raw.get("population")),
        "room": match[2] if match else None,
    }


def as_room(raw) -> dict:
    data = mapping(raw)
    return {
        "id": slug(string(data.get("token"))), "name": string(data.get("displayName"), string(data.get("name"))),
        "kind": integer(data.get("type")), "unread": max(0, integer(data.get("unreadMessages"))),
    }


def as_message(row, user_id: str):
    message = string(row.get("message"))
    parameters = mapping(row.get("messageParameters"))
    file_id = None
    for key, raw in parameters.items():
        item = mapping(raw)
        if name := string(item.get("name")):
            message = message.replace("{" + key + "}", name)
        if item.get("type") == "file" and integer(item.get("id")) > 0:
            file_id = integer(item.get("id"))
    return {
        "id": integer(row.get("id")), "message": message,
        "author": string(row.get("actorDisplayName")), "timestamp": integer(row.get("timestamp")),
        "own": row.get("actorType") == "users" and row.get("actorId") == user_id,
        "system": bool(row.get("systemMessage")), "file_id": file_id,
    }


class NewTeam(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    kind: Literal["business", "project", "study", "community"]
    description: str = Field(default="", max_length=500)


class AccountTarget(BaseModel):
    user_id: str = Field(min_length=1, max_length=255)


class MemberRole(BaseModel):
    role: Literal["member", "moderator", "admin"]


class NewMessage(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


class NewTask(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    due: str | None = Field(default=None, pattern=r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$")
    assignee: str | None = Field(default=None, max_length=255)


class Collaboration:
    def __init__(self, upstream: Nextcloud, session: Session):
        self.upstream = upstream
        self.session = session

    async def resource(self, method, path, *, params=None, body=None, ocs=True, empty=False):
        status, content, _ = await self.upstream.request(
            method, path, credential=self.session.credential, params={"format": "json", **(params or {})} if ocs else params,
            headers={"Accept": "application/json", "OCS-APIRequest": "true"},
            json=body, accepted=(200, 201, 204, 304, 400, 403, 404, 405, 409, 412),
            payload_statuses=(200, 201), limit=4 * 1024 * 1024,
        )
        if status == 304 and empty:
            return []
        if status in {400, 403, 404, 405, 409, 412}:
            raise Problem(status, "collaboration_unavailable" if status in {404, 405} else "collaboration_rejected")
        if status == 204:
            return None
        try:
            decoded = json.loads(content)
        except (ValueError, RecursionError):
            raise Problem(502, "upstream_response_invalid") from None
        if not ocs:
            return decoded
        response = mapping(mapping(decoded).get("ocs"))
        meta = mapping(response.get("meta"))
        code = integer(meta.get("statuscode"))
        if code in {401, 997}:
            raise Problem(401, "session_invalid")
        if meta.get("status") != "ok" or code not in {100, 200, 201, 204}:
            raise Problem(400, "collaboration_rejected")
        return response.get("data")

    async def teams(self):
        data = await self.resource("GET", CIRCLES, params={"limit": 100})
        return [as_team(record) for record in rows(data) if record.get("id") and record.get("initiator")]

    async def team(self, team_id: str, *, minimum: str | None = None):
        team = as_team(mapping(await self.resource("GET", f"{CIRCLES}/{slug(team_id)}")))
        if not team["id"]:
            raise Problem(404, "collaboration_unavailable")
        role_order = ["invited", *ROLES.values()]
        if minimum and role_order.index(team["role"]) < role_order.index(minimum):
            raise Problem(403, "collaboration_rejected")
        return team

    async def create_team(self, body: NewTeam):
        name = body.name.strip()
        if len(name) < 2:
            raise Problem(400, "invalid_request")
        result = await self.resource("POST", CIRCLES, body={"name": name, "createTeamFolder": True})
        team = as_team(mapping(result))
        if not team["id"]:
            raise Problem(502, "upstream_response_invalid")
        await self.set_team_description({**team, "kind": body.kind, "description": body.description.strip()})
        return {**team, "kind": body.kind, "description": body.description.strip()}

    async def set_team_description(self, team: dict):
        label = TEAM_TYPES.get(team["kind"], TEAM_TYPES["project"])
        room = f" · Talk {team['room']}" if team["room"] else ""
        value = f"Nexora · {label}{room}\n{team['description']}"
        await self.resource("PUT", f"{CIRCLES}/{slug(team['id'])}/description", body={"value": value})

    async def members(self, team_id: str):
        data = await self.resource("GET", f"{CIRCLES}/{slug(team_id)}/members", params={"limit": 150})
        return [as_member(row) for row in rows(data)]

    async def team_folder(self, team_id: str):
        try:
            data = mapping(await self.resource("GET", f"/ocs/v2.php/apps/circles/teams/{slug(team_id)}/folder"))
        except Problem as error:
            if error.status in {403, 404, 405}:
                return {"path": None}
            raise
        path = string(data.get("mountPoint")).strip("/")
        if path:
            item_path(path)
        return {"path": path or None}

    async def join_team(self, team_id: str):
        await self.resource("PUT", f"{CIRCLES}/{slug(team_id)}/join")

    async def invite(self, team_id: str, user: str):
        await self.resource("POST", f"{CIRCLES}/{slug(team_id)}/members", body={"userId": user, "type": 1})

    async def role(self, team_id: str, member_id: str, role: str):
        level = next(level for level, value in ROLES.items() if value == role)
        await self.resource("PUT", f"{CIRCLES}/{slug(team_id)}/members/{slug(member_id)}/level", body={"level": level})

    async def remove_member(self, team_id: str, member_id: str):
        await self.resource("DELETE", f"{CIRCLES}/{slug(team_id)}/members/{slug(member_id)}")

    async def users(self, query: str):
        if len(query.strip()) < 2:
            return []
        data = mapping(await self.resource("GET", DIRECTORY, params={
            "search": query.strip(), "lookup": "false", "perPage": 12, "itemType": "file", "shareType": 0,
        }))
        exact = mapping(data.get("exact"))
        users = {}
        for row in rows(exact.get("users")) + rows(data.get("users")):
            identifier = string(mapping(row.get("value")).get("shareWith"))
            if identifier and identifier != self.session.profile.id:
                users[identifier] = {"id": identifier, "name": string(row.get("label"), identifier)}
        return list(users.values())[:15]

    async def rooms(self):
        data = await self.resource("GET", f"{TALK}/v4/room")
        return [as_room(row) for row in rows(data) if row.get("token") and not row.get("isArchived")]

    async def open_contact(self, user: str):
        return as_room(await self.resource("POST", f"{TALK}/v4/room", body={"roomType": 1, "invite": user}))

    async def open_team_room(self, team_id: str):
        team = await self.team(team_id)
        if team["room"]:
            return as_room(await self.resource("GET", f"{TALK}/v4/room/{slug(team['room'])}"))
        if team["role"] not in {"admin", "owner"}:
            raise Problem(403, "collaboration_rejected")
        room = as_room(await self.resource("POST", f"{TALK}/v4/room", body={
            "roomType": 2, "invite": team_id, "source": "circles", "roomName": team["name"],
        }))
        await self.set_team_description({**team, "room": room["id"]})
        return room

    async def messages(self, room: str):
        data = await self.resource("GET", f"{TALK}/v1/chat/{slug(room)}", empty=True, params={
            "lookIntoFuture": 0, "limit": 60, "markNotificationsAsRead": 0,
        })
        return sorted((as_message(row, self.session.profile.id) for row in rows(data) if row.get("id")),
                      key=lambda row: row["id"])

    async def send(self, room: str, message: str):
        if not message.strip():
            raise Problem(400, "invalid_request")
        await self.resource("POST", f"{TALK}/v1/chat/{slug(room)}", body={"message": message.strip()})

    async def feed(self, activity=False):
        data = await self.resource("GET", ACTIVITY if activity else NOTICES, empty=True,
                                   params={"limit": 40} if activity else None)
        return [{
            "id": integer(row.get("activity_id" if activity else "notification_id")),
            "title": string(row.get("subject")), "detail": string(row.get("message")),
            "time": string(row.get("datetime")), "app": string(row.get("app")),
        } for row in rows(data)[:60]]

    async def dismiss(self, item_id: int):
        await self.resource("DELETE", f"{NOTICES}/{item_id}")

    async def team_boards(self, team_id: str):
        await self.team(team_id)
        data = await self.resource("GET", f"{DECK}/boards", ocs=False)
        return [{"id": integer(board.get("id")), "title": string(board.get("title"))}
                for board in rows(data) if not board.get("archived")
                and any(integer(acl.get("type")) == 7 and
                        (acl.get("participant") == team_id or mapping(acl.get("participant")).get("uid") == team_id)
                        for acl in rows(board.get("acl")))]

    async def create_board(self, team_id: str):
        team = await self.team(team_id, minimum="admin")
        current = await self.team_boards(team_id)
        if current:
            return current[0]
        board = mapping(await self.resource("POST", f"{DECK}/boards", ocs=False,
                                            body={"title": team["name"], "color": "A78BFA"}))
        board_id = integer(board.get("id"))
        if board_id < 1:
            raise Problem(502, "upstream_response_invalid")
        dest = f"{DECK}/boards/{board_id}"
        await self.resource("POST", f"{dest}/acl", ocs=False, body={
            "type": 7, "participant": team_id, "permissionEdit": True, "permissionShare": False,
            "permissionManage": False,
        })
        start = {"business": "Jobdesk", "project": "Rencana", "study": "Pembagian tugas"}.get(team["kind"], "Rencana")
        for index, title in enumerate((start, "Dikerjakan", "Selesai", "Agenda")):
            await self.resource("POST", f"{dest}/stacks", ocs=False, body={"title": title, "order": index})
        return {"id": board_id, "title": team["name"]}

    async def stacks(self, board_id: int):
        data = await self.resource("GET", f"{DECK}/boards/{board_id}/stacks", ocs=False)
        return [{
            "id": integer(stack.get("id")), "title": string(stack.get("title")),
            "cards": [{"id": integer(card.get("id")), "title": string(card.get("title")),
                       "description": string(card.get("description")), "due": string(card.get("duedate")),
                       "assignees": [string(mapping(user.get("participant")).get("displayname"))
                                     for user in rows(card.get("assignedUsers"))]}
                      for card in rows(stack.get("cards")) if not card.get("archived")],
        } for stack in rows(data)]

    async def task(self, board_id: int, stack_id: int, body: NewTask):
        if not body.title.strip():
            raise Problem(400, "invalid_request")
        await self.resource("POST", f"{DECK}/boards/{board_id}/stacks/{stack_id}/cards", ocs=False, body={
            "title": body.title.strip(), "description": body.description.strip(), "type": "plain",
            "order": 999, "duedate": body.due,
            "users": [{"id": body.assignee, "type": 0}] if body.assignee else [],
        })

    async def move_task(self, board_id: int, stack_id: int, card_id: int, destination: int):
        board = f"{DECK}/boards/{board_id}/stacks"
        source = mapping(await self.resource("GET", f"{board}/{stack_id}", ocs=False))
        dest = mapping(await self.resource("GET", f"{board}/{destination}", ocs=False))
        if integer(source.get("boardId")) != board_id or integer(dest.get("boardId")) != board_id:
            raise Problem(400, "collaboration_rejected")
        card = mapping(await self.resource("GET", f"{board}/{stack_id}/cards/{card_id}", ocs=False))
        if integer(card.get("stackId")) != stack_id:
            raise Problem(409, "source_changed")
        await self.resource("PUT", f"{DECK_OCS}/cards/{card_id}/reorder", body={"stackId": destination, "order": 999})
