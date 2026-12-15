import base64
from secrets import token_urlsafe
from time import monotonic
from urllib.parse import parse_qs, quote
from xml.sax.saxutils import escape

import httpx
import pytest
from fastapi.testclient import TestClient

from gateway.app.api import FLOW_COOKIE, SESSION_COOKIE
from gateway.app.config import API, Settings
from gateway.app.dav import parse_multistatus
from gateway.app.errors import Problem
from gateway.app.main import create_app
from gateway.app.sessions import key

ORIGIN = "https://cloud.test"
UPSTREAM = "https://upstream.test"
NAMESPACES = 'xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns"'


def ocs(data, code=200, status="ok"):
    return httpx.Response(200, json={"ocs": {"meta": {"status": status, "statuscode": code}, "data": data}})


def entry(path, properties):
    return f"""<d:response><d:href>{escape(path)}</d:href>
    <d:propstat><d:prop>{properties}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
    <d:propstat><d:prop><oc:owner-display-name>ignored</oc:owner-display-name></d:prop>
    <d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response>"""


FOLDER = "<d:resourcetype><d:collection/></d:resourcetype>"
FILE = "<d:resourcetype/><d:getcontentlength>22</d:getcontentlength><oc:favorite>1</oc:favorite>"
SHARED = "<oc:share-types><oc:share-type>0</oc:share-type></oc:share-types>"


class ProtocolFixture:
    def __init__(self):
        self.account = "alice"
        self.grant = False
        self.tokens = {}
        self.passwords = {user: token_urlsafe(24) for user in ("alice", "bob")}
        self.received = []
        self.revocations = []
        self.failure = None
        self.available = 750

    def account_of(self, request):
        if "authorization" not in request.headers:
            return None
        secret = base64.b64decode(request.headers["authorization"].split()[1]).decode()
        user, password = secret.split(":", 1)
        user = user.removesuffix("@example.test")
        return user if self.passwords.get(user) == password and user not in self.revocations else None

    def __call__(self, request):
        assert request.url.host == "upstream.test"
        assert "cookie" not in request.headers
        method = request.method
        path = request.url.path
        user = self.account_of(request)
        self.received.append((method, path, user, request.headers.get("depth")))
        if path == "/index.php/login/v2":
            token = token_urlsafe(24)
            self.tokens[token] = self.account
            return httpx.Response(200, headers={"Set-Cookie": "upstream_session=fixture; Secure"}, json={
                "login": (ORIGIN if self.failure != "external_login" else "https://external.invalid") + "/login/v2/flow/" + token_urlsafe(24),
                "poll": {"endpoint": UPSTREAM + "/index.php/login/v2/poll", "token": token},
            })
        if path == "/index.php/login/v2/poll":
            if not self.grant:
                return httpx.Response(404)
            user = self.tokens.pop(parse_qs(request.content.decode())["token"][0])
            return httpx.Response(200, json={"server": UPSTREAM, "loginName": user + "@example.test", "appPassword": self.passwords[user]})
        if path == "/status.php":
            if self.failure == "network":
                raise httpx.ConnectError("fixture offline")
            return httpx.Response(200, json={"installed": True, "maintenance": False, "needsDbUpgrade": False, "versionstring": "35.0.4"})
        if not user:
            return httpx.Response(401)
        if path == "/ocs/v2.php/cloud/user":
            assert request.headers["ocs-apirequest"] == "true"
            if self.failure == "ocs":
                return ocs({}, code=998, status="failure")
            return ocs({"id": user, "displayname": user.title(), "enabled": True, "email": ""})
        if path == "/ocs/v2.php/core/apppassword":
            if self.failure == "revoke":
                return httpx.Response(503)
            self.revocations.append(user)
            return ocs([])
        root = f"/remote.php/dav/files/{user}/"
        if not path.startswith(root):
            return httpx.Response(403)
        if self.failure == "timeout":
            raise httpx.ReadTimeout("fixture timeout")
        if self.failure == "bad_xml":
            return httpx.Response(207, content="<not-multistatus/>")
        empty = root + "Folder kosong"
        shared = root + "File bersama.txt"
        private = root + "Riset é.txt"
        encode = lambda relative: quote(relative, safe="/")
        if method == "REPORT":
            entries = entry(encode(private), FILE) if user == "alice" else entry(encode(shared), FILE + SHARED)
        elif request.headers["depth"] == "0" and path == root:
            entries = entry(root, f"<d:quota-used-bytes>250</d:quota-used-bytes><d:quota-available-bytes>{self.available}</d:quota-available-bytes>")
        elif path == root:
            entries = entry(root, FOLDER) + entry(encode(empty) + "/", FOLDER) + entry(encode(shared), FILE + SHARED)
            if user == "alice":
                entries += entry(encode(private), FILE)
            # Even a stray upstream href outside the authenticated root must be dropped.
            entries += entry("/remote.php/dav/files/other/File.txt", FILE)
        elif path == empty:
            entries = entry(encode(empty) + "/", FOLDER)
        elif path == private and user == "alice":
            assert b"Riset%20%C3%A9.txt" in request.url.raw_path
            entries = entry(encode(private), FILE)
        else:
            return httpx.Response(404)
        return httpx.Response(207, content=f"<d:multistatus {NAMESPACES}>{entries}</d:multistatus>")


@pytest.fixture
def gateway():
    upstream = ProtocolFixture()
    settings = Settings(upstream=UPSTREAM, origins={ORIGIN}, poll_seconds=1)
    app = create_app(settings, httpx.MockTransport(upstream))
    with TestClient(app, base_url=ORIGIN) as browser:
        yield browser, upstream, app.state.store


def post(browser, path, csrf=None, origin=ORIGIN):
    return browser.post(API + path, headers={"Origin": origin, **({"X-CSRF-Token": csrf} if csrf else {})})


def login(browser, upstream):
    start = post(browser, "/auth/login/start")
    assert start.status_code == 200
    upstream.grant = True
    response = post(browser, "/auth/login/poll", start.json()["csrf_token"])
    assert response.json()["state"] == "authorized"
    return response.json()["session"]


def test_login_cookie_rotation_pending_and_identity(gateway):
    browser, upstream, store = gateway
    assert browser.get(API + "/files").status_code == 401
    start = post(browser, "/auth/login/start")
    assert start.status_code == 200
    assert "HttpOnly" in start.headers["set-cookie"] and "Secure" in start.headers["set-cookie"]
    assert start.headers["cache-control"] == "no-store"
    assert all(token not in start.text for token in upstream.tokens)
    assert start.json()["login_url"].startswith(ORIGIN)
    csrf = start.json()["csrf_token"]
    flow_key = key(browser.cookies.get(FLOW_COOKIE))
    assert post(browser, "/auth/login/poll", csrf).json()["state"] == "pending"
    assert post(browser, "/auth/login/poll", csrf).status_code == 429
    upstream.grant = True
    store.flows[flow_key].next_poll = 0
    result = post(browser, "/auth/login/poll", csrf)
    assert result.json()["state"] == "authorized"
    assert result.json()["session"]["user"]["id"] == "alice"
    assert upstream.passwords["alice"] not in result.text
    assert browser.cookies.get(FLOW_COOKIE) is None
    assert key(browser.cookies.get(SESSION_COOKIE)) != flow_key
    assert browser.get(API + "/auth/me").json()["user"]["id"] == "alice"


def test_collaboration_requires_session_and_csrf(gateway):
    browser, upstream, _ = gateway
    assert browser.get(API + "/collaboration/teams").status_code == 401
    session = login(browser, upstream)
    expanded = API + "/collaboration/rooms/direct"
    body = {"user_id": "bob"}
    assert browser.post(expanded, headers={"Origin": ORIGIN}, json=body).status_code == 403
    assert browser.post(expanded, headers={
        "Origin": "https://elsewhere.invalid", "X-CSRF-Token": session["csrf_token"],
    }, json=body).status_code == 403
    assert not any("/spreed/" in call[1] for call in upstream.received)


def test_collaboration_normalizes_talk_payloads():
    from gateway.app.collaboration import as_message, as_room

    assert as_room({
        "token": "local-team", "displayName": "Working group", "type": 2, "unreadMessages": 1,
        "sessionId": "private-upstream-session",
    }) == {"id": "local-team", "name": "Working group", "kind": 2, "unread": 1}
    assert as_message({
        "id": 2, "actorType": "users", "actorId": "alice", "actorDisplayName": "Alice",
        "message": "Sent {file}", "messageParameters": {"file": {
            "name": "Meeting.txt", "type": "file", "id": "4", "link": "https://untrusted.test/",
        }},
    }, "alice") == {
        "id": 2, "author": "Alice", "message": "Sent Meeting.txt", "own": True, "file_id": 4,
        "system": False, "timestamp": 0,
    }


def test_origin_csrf_cancel_and_browser_binding(gateway):
    browser, _, _ = gateway
    assert post(browser, "/auth/login/start", origin="https://external.invalid").status_code == 403
    start = post(browser, "/auth/login/start").json()
    assert post(browser, "/auth/login/poll").status_code == 403
    assert post(browser, "/auth/login/cancel", "bad-csrf").status_code == 403
    flow = browser.cookies.get(FLOW_COOKIE)
    browser.cookies.clear()
    assert post(browser, "/auth/login/poll", start["csrf_token"]).json()["state"] == "expired"
    browser.cookies.set(FLOW_COOKIE, flow)
    assert post(browser, "/auth/login/cancel", start["csrf_token"]).json()["state"] == "cancelled"


def test_expired_transaction_and_session(gateway):
    browser, upstream, store = gateway
    start = post(browser, "/auth/login/start").json()
    store.flows[key(browser.cookies.get(FLOW_COOKIE))].expires_at = monotonic() - 1
    assert post(browser, "/auth/login/poll", start["csrf_token"]).json()["state"] == "expired"
    login(browser, upstream)
    store.sessions[key(browser.cookies.get(SESSION_COOKIE))].expires_at = monotonic() - 1
    assert browser.get(API + "/dashboard").status_code == 401
    assert browser.cookies.get(SESSION_COOKIE) is None
    assert len(store.expired_sessions(1)) == 1


def test_initiation_rate_limit(gateway):
    browser, upstream, _ = gateway
    for _ in range(8):
        assert post(browser, "/auth/login/start").status_code == 200
    limited = post(browser, "/auth/login/start")
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "60"
    assert len(upstream.tokens) == 8


def test_logout_revokes_and_replay_fails(gateway):
    browser, upstream, _ = gateway
    session = login(browser, upstream)
    token = browser.cookies.get(SESSION_COOKIE)
    assert post(browser, "/auth/logout").status_code == 403
    assert post(browser, "/auth/logout", session["csrf_token"]).json() == {"revoked": True}
    assert upstream.revocations == ["alice"]
    browser.cookies.set(SESSION_COOKIE, token)
    assert browser.get(API + "/files").status_code == 401


def test_logout_still_invalidates_on_upstream_failure(gateway):
    browser, upstream, _ = gateway
    session = login(browser, upstream)
    upstream.failure = "revoke"
    assert post(browser, "/auth/logout", session["csrf_token"]).json() == {"revoked": False}
    assert browser.get(API + "/files").status_code == 401


def test_invalid_login_authority_and_envelope(gateway):
    browser, upstream, _ = gateway
    upstream.failure = "external_login"
    assert post(browser, "/auth/login/start").json()["error"]["code"] == "upstream_url_invalid"
    upstream.failure = "ocs"
    start = post(browser, "/auth/login/start").json()
    upstream.grant = True
    assert post(browser, "/auth/login/poll", start["csrf_token"]).json()["error"]["code"] == "ocs_response_invalid"
    assert upstream.revocations == ["alice"]
    assert browser.get(API + "/auth/me").status_code == 401


def test_multistatus_folders_unicode_and_missing_metadata(gateway):
    browser, upstream, _ = gateway
    login(browser, upstream)
    listing = browser.get(API + "/files").json()
    files = listing["files"]
    assert [file["name"] for file in files] == ["Folder kosong", "File bersama.txt", "Riset é.txt"]
    assert files[0]["is_folder"] is True and files[1]["shared"] is True
    assert files[2]["owner"] is None
    assert browser.get(API + "/files", params={"path": "Folder kosong"}).json()["files"] == []
    assert browser.get(API + "/files/metadata", params={"path": "Riset é.txt"}).json()["size"] == 22
    assert browser.get(API + "/favorites").json()[0]["name"] == "Riset é.txt"
    assert all(depth in {None, "0", "1"} for _, _, _, depth in upstream.received)


def test_quota_dashboard_and_status(gateway):
    browser, upstream, _ = gateway
    login(browser, upstream)
    assert browser.get(API + "/storage/quota").json() == {
        "state": "limited", "used": 250, "available": 750, "total": 1000, "percentage": 25.0,
    }
    assert browser.get(API + "/dashboard").json()["root_count"] == 3
    for available, expected in { -3: "unlimited", -2: "unknown", -1: "uncomputed" }.items():
        upstream.available = available
        data = browser.get(API + "/storage/quota").json()
        assert data["state"] == expected and data["total"] is None and data["percentage"] is None
    assert browser.get(API + "/server/status").json()["available"] is True
    upstream.failure = "network"
    assert browser.get(API + "/server/status").json()["available"] is False


def test_bad_dav_response_and_timeout(gateway):
    browser, upstream, _ = gateway
    login(browser, upstream)
    upstream.failure = "bad_xml"
    assert browser.get(API + "/files").json()["error"]["code"] == "dav_response_invalid"
    upstream.failure = "timeout"
    assert browser.get(API + "/files").status_code == 504
    with pytest.raises(Problem, match="dav_response_invalid"):
        parse_multistatus(b'<!DOCTYPE d [<!ENTITY x SYSTEM "https://example.invalid">]><d>&x;</d>', UPSTREAM, "alice")


def test_two_accounts_follow_upstream_permissions(gateway):
    browser, upstream, _ = gateway
    alice = login(browser, upstream)
    assert "Riset é.txt" in browser.get(API + "/files").text
    browser.cookies.clear()
    upstream.account = "bob"
    bob = login(browser, upstream)
    assert alice["cache_scope"] != bob["cache_scope"]
    result = browser.get(API + "/files", params={"user": "alice"})
    assert "Riset é.txt" not in result.text and "File bersama.txt" in result.text
    assert browser.get(API + "/files/metadata", params={"path": "Riset é.txt"}).status_code == 404
    for path in ("../alice", "/remote.php/dav/files/alice", "folder/../alice", "folder\\alice"):
        assert browser.get(API + "/files", params={"path": path}).status_code == 400
    assert all(user != "bob" or "/files/alice" not in path for _, path, user, _ in upstream.received)


def test_revocation_from_nextcloud_invalidates_bff(gateway):
    browser, upstream, _ = gateway
    login(browser, upstream)
    upstream.revocations.append("alice")
    assert browser.get(API + "/auth/me").status_code == 401
    assert browser.cookies.get(SESSION_COOKIE) is None
