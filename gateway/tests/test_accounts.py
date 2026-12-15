import base64
import json
from urllib.parse import parse_qs

import httpx
import pytest
from fastapi.testclient import TestClient

from gateway.app.config import API, Settings
from gateway.app.main import create_app

from test_gateway import ORIGIN, UPSTREAM, ProtocolFixture, login, ocs

CLOUD = "/ocs/v2.php/cloud"


class AccountFixture(ProtocolFixture):
    def __init__(self):
        super().__init__()
        self.groups = ["admin"]
        self.writes = []

    def __call__(self, request):
        path = request.url.path
        if path == CLOUD + "/user":
            user = self.account_of(request)
            assert user == "alice"
            return ocs({"id": user, "enabled": True, "groups": self.groups})
        if request.method == "GET" and path.startswith(CLOUD):
            assert self.account_of(request) == "alice"
            if path == CLOUD + "/users/details":
                return ocs({"users": {"new": {"id": "new", "enabled": False, "groups": []}}})
            if path == CLOUD + "/groups":
                return ocs({"groups": ["admin", "staff"]})
        if path.startswith(CLOUD + "/users"):
            auth = base64.b64decode(request.headers["authorization"].split()[1]).decode()
            if auth != "alice@example.test:fixture-admin":
                return httpx.Response(401)
            self.writes.append((request.method, path, request.url.params.get("groupid"), request.content))
            return ocs([])
        return super().__call__(request)


@pytest.fixture
def account_gateway():
    upstream = AccountFixture()
    settings = Settings(upstream=UPSTREAM, origins={ORIGIN}, registration_enabled=True)
    with TestClient(create_app(settings, httpx.MockTransport(upstream)), base_url=ORIGIN) as browser:
        yield browser, upstream


def test_registration_path_and_live_role(account_gateway):
    browser, upstream = account_gateway
    assert not Settings(upstream=UPSTREAM, origins={ORIGIN}).registration_enabled
    assert browser.get(API + "/auth/registration").json() == {"url": "/index.php/apps/registration/"}
    assert browser.get(API + "/admin/accounts").status_code == 401
    session = login(browser, upstream)
    assert session["user"]["is_admin"] is True
    response = browser.get(API + "/admin/accounts")
    assert response.json()["accounts"][0]["enabled"] is False
    assert browser.get(API + "/admin/groups").json() == {"groups": ["admin", "staff"]}

    upstream.groups = ["staff"]
    assert browser.get(API + "/admin/accounts").status_code == 403
    response = browser.post(
        API + "/admin/accounts/action",
        headers={"Origin": ORIGIN, "X-CSRF-Token": session["csrf_token"]},
        json={"id": "new", "action": "enable", "admin_password": "fixture-admin"},
    )
    assert response.status_code == 403
    assert not upstream.writes


def test_account_actions_require_csrf_and_confirmation(account_gateway):
    browser, upstream = account_gateway
    session = login(browser, upstream)
    headers = {"Origin": ORIGIN, "X-CSRF-Token": session["csrf_token"]}
    body = {"id": "new", "action": "disable", "admin_password": "fixture-admin"}
    action = API + "/admin/accounts/action"

    assert browser.post(action, headers={"Origin": ORIGIN}, json=body).status_code == 403
    assert browser.post(action, headers=headers, json={**body, "id": "alice"}).status_code == 409
    assert browser.post(action, headers=headers, json={**body, "action": "delete"}).status_code == 422
    assert browser.post(action, headers=headers, json={**body, "id": ".."}).status_code == 422
    wrong = browser.post(action, headers=headers, json={**body, "admin_password": "wrong"})
    assert wrong.json() == {"error": {"code": "admin_confirmation_failed"}}
    assert "set-cookie" not in wrong.headers
    assert not upstream.writes

    response = browser.post(API + "/admin/accounts/create", headers=headers, json={
        "id": "new", "display_name": "New account", "password": "fixture-user", "admin_password": "fixture-admin",
    })
    assert response.status_code == 201
    assert "fixture-user" not in response.text
    assert parse_qs(upstream.writes[-1][3].decode())["userid"] == ["new"]

    response = browser.post(API + "/admin/accounts/update", headers=headers, json={
        "id": "new", "quota": "10 GB", "admin_password": "fixture-admin",
    })
    assert response.status_code == 200
    assert upstream.writes[-1][:2] == ("PATCH", CLOUD + "/users/new")
    assert json.loads(upstream.writes[-1][3]) == {"quota": "10 GB"}

    group = {**body, "group": "admin"}
    for command, method in [("add_group", "POST"), ("remove_group", "DELETE")]:
        assert browser.post(action, headers=headers, json={**group, "action": command}).status_code == 200
        assert upstream.writes[-1][:3] == (method, CLOUD + "/users/new/groups", "admin")

    for command in ("enable", "disable"):
        assert browser.post(action, headers=headers, json={**body, "action": command}).status_code == 200
        assert upstream.writes[-1][:2] == ("PUT", f"{CLOUD}/users/new/{command}")
    assert browser.post(action, headers=headers, json={**body, "action": "delete", "confirm_id": "new"}).status_code == 200
    assert upstream.writes[-1][:2] == ("DELETE", CLOUD + "/users/new")
