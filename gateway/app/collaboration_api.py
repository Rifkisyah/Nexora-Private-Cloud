from typing import Annotated

from fastapi import APIRouter, Path, Query, Request
from pydantic import BaseModel, Field

from .api import Account, FileWriter
from .collaboration import AccountTarget, Collaboration, MemberRole, NewMessage, NewTask, NewTeam
from .config import API

router = APIRouter(prefix=API + "/collaboration")
PositiveId = Annotated[int, Path(gt=0, le=2**53 - 1)]


def upstream(request, session):
    return Collaboration(request.app.state.upstream, session)


@router.get("/teams")
async def list_teams(request: Request, session: Account):
    return await upstream(request, session).teams()


@router.post("/teams")
async def create_team(request: Request, session: FileWriter, body: NewTeam):
    return await upstream(request, session).create_team(body)


@router.get("/teams/{team_id}")
async def team_details(request: Request, session: Account, team_id: str):
    adapter = upstream(request, session)
    team = await adapter.team(team_id)
    return {**team, "members": await adapter.members(team_id)}


@router.post("/teams/{team_id}/join")
async def join_team(request: Request, session: FileWriter, team_id: str):
    await upstream(request, session).join_team(team_id)
    return {"ok": True}


@router.get("/teams/{team_id}/folder")
async def team_folder(request: Request, session: Account, team_id: str):
    return await upstream(request, session).team_folder(team_id)


@router.post("/teams/{team_id}/members")
async def add_member(request: Request, session: FileWriter, team_id: str, body: AccountTarget):
    await upstream(request, session).invite(team_id, body.user_id)
    return {"ok": True}


@router.post("/teams/{team_id}/members/{member_id}/role")
async def role(request: Request, session: FileWriter, team_id: str, member_id: str, body: MemberRole):
    await upstream(request, session).role(team_id, member_id, body.role)
    return {"ok": True}


@router.post("/teams/{team_id}/members/{member_id}/remove")
async def remove_member(request: Request, session: FileWriter, team_id: str, member_id: str):
    await upstream(request, session).remove_member(team_id, member_id)
    return {"ok": True}


@router.get("/users")
async def users(request: Request, session: Account, q: Annotated[str, Query(min_length=2, max_length=100)]):
    return await upstream(request, session).users(q)


@router.get("/rooms")
async def rooms(request: Request, session: Account):
    return await upstream(request, session).rooms()


@router.post("/rooms/direct")
async def direct(request: Request, session: FileWriter, body: AccountTarget):
    return await upstream(request, session).open_contact(body.user_id)


@router.post("/teams/{team_id}/room")
async def team_room(request: Request, session: FileWriter, team_id: str):
    async with request.app.state.collaboration_lock:
        return await upstream(request, session).open_team_room(team_id)


@router.get("/rooms/{room}/messages")
async def messages(request: Request, session: Account, room: str):
    return await upstream(request, session).messages(room)


@router.post("/rooms/{room}/messages")
async def send_message(request: Request, session: FileWriter, room: str, body: NewMessage):
    await upstream(request, session).send(room, body.message)
    return {"ok": True}


@router.get("/notifications")
async def notifications(request: Request, session: Account):
    return await upstream(request, session).feed()


@router.get("/activity")
async def activity(request: Request, session: Account):
    return await upstream(request, session).feed(activity=True)


@router.post("/notifications/{item_id}/dismiss")
async def dismiss(request: Request, session: FileWriter, item_id: PositiveId):
    await upstream(request, session).dismiss(item_id)
    return {"ok": True}


@router.get("/teams/{team_id}/boards")
async def boards(request: Request, session: Account, team_id: str):
    return await upstream(request, session).team_boards(team_id)


@router.post("/teams/{team_id}/boards")
async def create_board(request: Request, session: FileWriter, team_id: str):
    async with request.app.state.collaboration_lock:
        return await upstream(request, session).create_board(team_id)


@router.get("/boards/{board_id}/stacks")
async def tasks(request: Request, session: Account, board_id: PositiveId):
    return await upstream(request, session).stacks(board_id)


@router.post("/boards/{board_id}/stacks/{stack_id}/cards")
async def create_task(request: Request, session: FileWriter, board_id: PositiveId, stack_id: PositiveId, body: NewTask):
    await upstream(request, session).task(board_id, stack_id, body)
    return {"ok": True}


class MoveTask(BaseModel):
    stack_id: int = Field(gt=0, le=2**53 - 1)


@router.post("/boards/{board_id}/stacks/{stack_id}/cards/{card_id}/move")
async def move_task(
    request: Request, session: FileWriter, board_id: PositiveId, stack_id: PositiveId, card_id: PositiveId, body: MoveTask,
):
    await upstream(request, session).move_task(board_id, stack_id, card_id, body.stack_id)
    return {"ok": True}


