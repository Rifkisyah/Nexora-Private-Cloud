from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints

from .api import Account, WritableAccount
from .config import API
from .errors import Problem
from .nextcloud import valid_secret_field
from .sessions import Credential, Session

router = APIRouter(prefix=API)
CLOUD = "/ocs/v2.php/cloud"
PAGE_SIZE = 25
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
UserId = Annotated[str, StringConstraints(min_length=1, max_length=512)]


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    admin_password: SecretStr = Field(min_length=1, max_length=1024)


class NewAccount(Confirmation):
    id: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_.@+-]{1,64}$")]
    display_name: Text = ""
    email: Text = ""
    password: SecretStr = Field(min_length=1, max_length=1024)


class AccountUpdate(Confirmation):
    id: UserId
    display_name: Annotated[Text, Field(min_length=1)] | None = None
    email: Text | None = None
    quota: Text | None = None
    password: SecretStr | None = Field(default=None, min_length=1, max_length=1024)


class AccountAction(Confirmation):
    id: UserId
    action: Literal["enable", "disable", "delete", "add_group", "remove_group"]
    group: UserId | None = None
    confirm_id: UserId | None = None


def user_path(user_id: str) -> str:
    if not valid_secret_field(user_id) or user_id in {".", ".."} or any(c in user_id for c in "/\\"):
        raise Problem(422, "invalid_request")
    return f"{CLOUD}/users/{quote(user_id, safe='')}"


def string_list(value: object) -> list[str]:
    if isinstance(value, list) and all(isinstance(item, str) for item in value):
        return value
    raise Problem(502, "ocs_response_invalid")


async def require_admin(request: Request, session: Session):
    upstream = request.app.state.upstream
    profile = await upstream.profile(session.credential)
    if profile.id != session.profile.id:
        raise Problem(401, "session_invalid")
    if not profile.is_admin:
        raise Problem(403, "admin_required")
    return upstream


@router.get("/auth/registration")
async def registration(request: Request):
    return {"url": "/index.php/apps/registration/" if request.app.state.settings.registration_enabled else None}


@router.get("/admin/accounts")
async def list_accounts(
    request: Request, session: Account, search: Annotated[str, Query(max_length=100)] = "",
    offset: Annotated[int, Query(ge=0)] = 0,
):
    upstream = await require_admin(request, session)
    data = await upstream.ocs(
        "GET", f"{CLOUD}/users/details", session.credential,
        params={"search": search, "offset": offset, "limit": PAGE_SIZE},
    )
    users = data.get("users") if isinstance(data, dict) else None
    # PHP encodes an empty collection or an object keyed by sequential numeric IDs as a list.
    if isinstance(users, dict):
        users = list(users.values())
    if not isinstance(users, list):
        raise Problem(502, "ocs_response_invalid")
    result = []
    for user in users:
        if not isinstance(user, dict) or not isinstance(user.get("id"), str):
            raise Problem(502, "ocs_response_invalid")
        groups = user.get("groups")
        enabled = user.get("enabled")
        result.append({
            "id": user["id"],
            "display_name": user.get("displayname") or user.get("display-name") or user["id"],
            "email": user.get("email") or "",
            "groups": string_list(groups) if groups is not None else None,
            "enabled": enabled if isinstance(enabled, bool) else None,
        })
    return {"accounts": result, "next_offset": offset + PAGE_SIZE if len(users) >= PAGE_SIZE else None}


@router.get("/admin/groups")
async def list_groups(request: Request, session: Account):
    upstream = await require_admin(request, session)
    data = await upstream.ocs("GET", f"{CLOUD}/groups", session.credential)
    return {"groups": string_list(data.get("groups") if isinstance(data, dict) else None)}


@router.post("/admin/accounts/create", status_code=201)
async def create_account(request: Request, session: WritableAccount, body: NewAccount):
    user_path(body.id)
    upstream = await require_admin(request, session)
    # Nextcloud confirms privileged OCS requests with the admin's password.
    credential = Credential(session.credential.login_name, body.admin_password.get_secret_value())
    await upstream.ocs(
        "POST", f"{CLOUD}/users", credential, provisioning=True,
        data={"userid": body.id, "displayName": body.display_name, "email": body.email,
              "password": body.password.get_secret_value()},
    )
    return {"ok": True}


@router.post("/admin/accounts/update")
async def update_account(request: Request, session: WritableAccount, body: AccountUpdate):
    upstream = await require_admin(request, session)
    target = user_path(body.id)
    fields = {
        key: value for key, value in {"displayName": body.display_name, "email": body.email, "quota": body.quota}.items()
        if value is not None
    }
    if body.password is not None:
        fields["password"] = body.password.get_secret_value()
    if not fields or (body.id == session.profile.id and body.password is not None):
        raise Problem(422, "invalid_request")
    credential = Credential(session.credential.login_name, body.admin_password.get_secret_value())
    await upstream.ocs("PATCH", target, credential, json=fields, provisioning=True)
    return {"ok": True}


@router.post("/admin/accounts/action")
async def act_on_account(request: Request, session: WritableAccount, body: AccountAction):
    upstream = await require_admin(request, session)
    target = user_path(body.id)
    if body.id == session.profile.id and (body.action in {"disable", "delete"} or
                                          (body.action == "remove_group" and body.group == "admin")):
        raise Problem(409, "self_account_protected")
    credential = Credential(session.credential.login_name, body.admin_password.get_secret_value())
    if body.action in {"add_group", "remove_group"}:
        if body.group is None:
            raise Problem(422, "invalid_request")
        method = "POST" if body.action == "add_group" else "DELETE"
        await upstream.ocs(method, f"{target}/groups", credential, params={"groupid": body.group}, provisioning=True)
    elif body.action == "delete":
        if body.confirm_id != body.id:
            raise Problem(422, "invalid_request")
        await upstream.ocs("DELETE", target, credential, provisioning=True)
    else:
        await upstream.ocs("PUT", f"{target}/{body.action}", credential, provisioning=True)

    if body.action in {"disable", "delete"}:
        sessions = request.app.state.store.sessions
        for lookup, entry in list(sessions.items()):
            if entry.profile.id == body.id:
                sessions.pop(lookup)
    return {"ok": True}
