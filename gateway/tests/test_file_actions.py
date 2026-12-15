import asyncio
from urllib.parse import quote

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.requests import ClientDisconnect

from gateway.app.config import API, MIB, Settings
from gateway.app.errors import Problem
from gateway.app.main import create_app
from gateway.app.sessions import Credential, Session
from gateway.app.schemas import Profile
from gateway.app.uploads import Uploads

from test_gateway import FOLDER, NAMESPACES, ORIGIN, UPSTREAM, ProtocolFixture, entry, login


class FilesProtocol(ProtocolFixture):
    def __init__(self):
        super().__init__()
        self.operations = []
        self.upload_error = None
        self.transfer_error = None

    def __call__(self, request):
        path, method = request.url.path, request.method
        if not path.startswith("/remote.php/dav/"):
            return super().__call__(request)
        user = self.account_of(request)
        if not user:
            return httpx.Response(401)
        root = f"/remote.php/dav/files/{user}/"
        uploads = f"/remote.php/dav/uploads/{user}/"
        assert path.startswith(root) or path.startswith(uploads)
        assert request.url.host == "upstream.test" and "cookie" not in request.headers
        relative = path[len(root):]
        if method == "PROPFIND":
            if relative in ("", "Folder", "Tujuan"):
                properties = FOLDER + "<oc:permissions>GCKDNV</oc:permissions>"
            elif relative == "dibagi.txt":
                properties = '<d:resourcetype/><oc:permissions>G</oc:permissions><d:getetag>"shared"</d:getetag>'
            elif relative == "khusus é.txt" and user == "alice":
                properties = '<d:resourcetype/><oc:permissions>GWDNV</oc:permissions><d:getetag>"existing"</d:getetag>'
            else:
                return httpx.Response(404)
            return httpx.Response(207, text=f'<d:multistatus {NAMESPACES}>{entry(quote(path, safe="/"), properties)}</d:multistatus>')
        self.operations.append((method, path, request.headers, len(request.content)))
        if method == "GET":
            if relative == "Folder":
                assert request.headers["accept"] == "application/zip"
                return httpx.Response(200, content=b"PK", headers={"Content-Type": "application/zip"})
            return httpx.Response(206, content=b"bc", headers={"Content-Range": "bytes 1-2/3", "Accept-Ranges": "bytes"})
        if method == "PROPPATCH":
            self.favorite_payload = request.content
            prop = "<oc:other/>" if self.upload_error else "<oc:favorite/>"
            return httpx.Response(207, text=f'<d:multistatus {NAMESPACES}>{entry(quote(path, safe="/"), prop)}</d:multistatus>')
        if self.upload_error and (method == "MOVE" and path.startswith(uploads) or method == "PUT" and path.startswith(root)):
            return httpx.Response(self.upload_error)
        if self.transfer_error and method in ("MOVE", "COPY", "DELETE"):
            return httpx.Response(self.transfer_error)
        return httpx.Response(204 if method == "DELETE" else 201)


@pytest.fixture
def files_gateway():
    upstream = FilesProtocol()
    settings = Settings(upstream=UPSTREAM, origins={ORIGIN}, upload_threshold_bytes=10 * MIB, upload_chunk_bytes=5 * MIB)
    with TestClient(create_app(settings, httpx.MockTransport(upstream)), base_url=ORIGIN) as browser:
        author = login(browser, upstream)
        yield browser, upstream, {"Origin": ORIGIN, "X-CSRF-Token": author["csrf_token"]}


def test_versioned_writes_distinguish_source_change_and_destination_collision(files_gateway):
    browser, upstream, headers = files_gateway
    source = "khusus é.txt"
    transfer = {"path": source, "destination": "Tujuan", "operation": "move"}
    route = API + "/files/transfer"
    stale = browser.post(route, headers=headers, json={**transfer, "source_etag": '"stale"'})
    assert stale.status_code == 412 and stale.json()["error"]["code"] == "source_changed"
    assert not upstream.operations
    assert browser.post(route, headers=headers, json={**transfer, "source_etag": "*"}).status_code == 400

    upstream.transfer_error = 412
    collision = browser.post(route, headers=headers, json={**transfer, "source_etag": '"existing"'})
    assert collision.status_code == 412 and collision.json()["error"]["code"] == "destination_conflict"
    assert upstream.operations[-1][2]["Overwrite"] == "F"
    assert upstream.operations[-1][2]["If-Match"] == '"existing"'

    delete = browser.post(API + "/files/delete", headers=headers, json={"path": source, "source_etag": '"existing"'})
    assert delete.status_code == 412 and delete.json()["error"]["code"] == "source_changed"
    assert upstream.operations[-1][2]["If-Match"] == '"existing"'


def test_metadata_mutation_rate_limit(files_gateway):
    browser, upstream, headers = files_gateway
    route = API + "/files/mkdir"
    for ordinal in range(60):
        assert browser.post(route, headers=headers, json={"path": f"Folder/Test {ordinal}"}).status_code == 200
    limited = browser.post(route, headers=headers, json={"path": "Folder/Limited"})
    assert limited.status_code == 429 and limited.json()["error"]["code"] == "file_rate_limited"
    assert limited.headers["Retry-After"] == "60"
    assert len(upstream.operations) == 60


def test_upload_put_unicode_empty_and_collision(files_gateway):
    browser, upstream, headers = files_gateway
    route = API + "/uploads/file"
    assert browser.get(API + "/uploads/limits").json()["threshold_bytes"] == 10 * MIB
    for path, data in [("Folder/kertas 雪.txt", b"abc"), ("Kosong.txt", b"")]:
        assert browser.put(route, params={"path": path}, headers=headers, content=data).json() == {"ok": True}
        method, _, forwarded, length = upstream.operations[-1]
        assert method == "PUT" and forwarded["If-None-Match"] == "*"
        assert int(forwarded["Content-Length"]) == length == len(data)

    params = {"path": "khusus é.txt"}
    assert browser.put(route, params=params, headers=headers, content=b"replace").status_code == 412
    assert browser.put(route, params=params, headers={**headers, "If-Match": '"stale"'}, content=b"replace").status_code == 412
    assert browser.put(route, params=params, headers={**headers, "If-Match": '"existing"'}, content=b"replace").json() == {"ok": True}
    assert upstream.operations[-1][2]["If-Match"] == '"existing"'
    assert browser.put(route, params=params, headers={**headers, "If-Match": "*"}, content=b"replace").status_code == 400


def test_chunk_assembly_and_cleanup(files_gateway):
    browser, upstream, headers = files_gateway
    route = API + "/uploads/file"
    payload = b"a" * (10 * MIB + 3)
    path = {"path": "Folder/besar.bin"}
    assert browser.put(route, params=path, headers=headers, content=payload).json() == {"ok": True}
    operations = upstream.operations[:]
    assert [item[0] for item in operations] == ["MKCOL", "PUT", "PUT", "PUT", "MOVE"]
    base = operations[0][1]
    assert base.startswith("/remote.php/dav/uploads/alice/nexora-")
    assert [item[1].removeprefix(base) for item in operations[1:]] == ["/00001", "/00002", "/00003", "/.file"]
    assert [item[3] for item in operations[1:4]] == [5 * MIB, 5 * MIB, 3]
    for _, _, forwarded, _ in operations:
        assert forwarded["Destination"] == UPSTREAM + "/remote.php/dav/files/alice/Folder/besar.bin"
    assert operations[-1][2]["Overwrite"] == "F"
    assert operations[-1][2]["OC-Total-Length"] == str(len(payload))

    upstream.operations.clear()
    upstream.upload_error = 507
    failed = browser.put(route, params=path, headers=headers, content=payload)
    assert failed.status_code == 507 and failed.json()["error"]["code"] == "storage_insufficient"
    assert upstream.operations[-1][:2] == ("DELETE", upstream.operations[0][1])
    assert upstream.operations[0][1] != base


def test_oversize_and_upstream_lock(files_gateway):
    browser, upstream, headers = files_gateway
    route = API + "/uploads/file"
    params = {"path": "baru.txt"}
    assert browser.put(route, params=params, headers={**headers, "Content-Length": str(1024 * MIB + 1)}).status_code == 413
    assert upstream.operations == []
    upstream.upload_error = 423
    failure = browser.put(route, params=params, headers=headers, content=b"a")
    assert failure.status_code == 423 and failure.json()["error"]["code"] == "file_locked"


def test_disconnect_cleans_chunk_collection():
    from gateway.app.nextcloud import Nextcloud

    async def scenario():
        upstream = FilesProtocol()
        settings = Settings(upstream=UPSTREAM, origins={ORIGIN}, upload_threshold_bytes=10 * MIB, upload_chunk_bytes=5 * MIB)
        service = Nextcloud(settings, httpx.MockTransport(upstream))
        session = Session(ORIGIN, Credential("alice", upstream.passwords["alice"]), Profile(id="alice", display_name="Alice"), 10)

        async def broken_stream():
            yield b"a" * (5 * MIB)
            raise ClientDisconnect()

        try:
            with pytest.raises(Problem, match="upload_cancelled"):
                await Uploads(service).save(session, "Folder/cancel.bin", 10 * MIB, None, broken_stream(), lambda: True)
            assert [call[0] for call in upstream.operations] == ["MKCOL", "PUT", "DELETE"]
            assert upstream.operations[0][1] == upstream.operations[-1][1]
        finally:
            await service.client.aclose()

    asyncio.run(scenario())


def test_file_mutations_and_protected_destinations(files_gateway):
    browser, upstream, headers = files_gateway

    def action(route, **body):
        return browser.post(API + "/files/" + route, headers=headers, json=body)

    assert action("mkdir", path="Folder/Baru").json() == {"ok": True}
    assert action("mkdir", path="Folder").status_code == 412
    assert action("mkdir", path="Folder", ensure=True).status_code == 200
    assert action("transfer", path="khusus é.txt", destination="ganti.txt", operation="move").status_code == 200
    assert action("transfer", path="Folder", destination="Tujuan/Folder", operation="move").status_code == 200
    assert action("transfer", path="Folder", destination="Tujuan/Folder", operation="copy").status_code == 200
    assert all(call[2]["Overwrite"] == "F" for call in upstream.operations if call[0] in ("MOVE", "COPY"))
    assert action("transfer", path="Folder", destination="Folder/anak", operation="move").status_code == 400
    assert action("transfer", path="Folder", destination="https://invalid.example/a", operation="copy").status_code == 400
    assert action("transfer", path="Folder", destination="../bob/Folder", operation="copy").status_code == 400
    assert action("delete", path="").status_code == 400
    assert action("delete", path="Folder").status_code == 200
    assert action("favorite", path="khusus é.txt", favorite=False).status_code == 200
    assert b"<oc:favorite>0</oc:favorite>" in upstream.favorite_payload
    assert action("favorite", path="khusus é.txt", favorite=True).status_code == 200
    assert b"<oc:favorite>1</oc:favorite>" in upstream.favorite_payload
    upstream.upload_error = 403
    assert action("favorite", path="khusus é.txt", favorite=True).json()["error"]["code"] == "favorite_not_saved"


def test_streamed_file_and_folder_download(files_gateway):
    browser, upstream, _ = files_gateway
    route = API + "/files/download"
    response = browser.get(route, params={"path": "khusus é.txt"}, headers={"Range": "bytes=1-2"})
    assert response.status_code == 206 and response.content == b"bc"
    assert response.headers["content-range"] == "bytes 1-2/3"
    assert response.headers["content-type"] == "application/octet-stream"
    assert response.headers["content-disposition"] == "attachment; filename*=UTF-8''khusus%20%C3%A9.txt"
    assert response.headers["cache-control"] == "no-store"
    assert upstream.operations[-1][2]["Range"] == "bytes=1-2"
    assert browser.get(route, params={"path": "Folder"}).headers["content-type"] == "application/zip"
    assert browser.get(route, params={"path": "khusus é.txt"}, headers={"Range": "bytes=1-2,4-5"}).status_code == 416


def test_mutations_reject_unauthorized_cross_user_and_read_only(files_gateway):
    browser, upstream, headers = files_gateway
    upload = API + "/uploads/file"
    params = {"path": "dibagi.txt"}
    assert browser.put(upload, params=params, content=b"x").status_code == 403
    assert browser.put(upload, params=params, headers={**headers, "Origin": "https://other.test"}, content=b"x").status_code == 403
    assert browser.put(upload, params=params, headers={**headers, "If-Match": '"shared"'}, content=b"x").status_code == 403
    assert browser.put(upload, params={"path": "../bob/target"}, headers=headers, content=b"x").status_code == 400
    assert browser.post(API + "/files/delete", headers=headers, json=params).status_code == 403
    assert browser.post(API + "/files/transfer", headers=headers, json={
        **params, "destination": "Tujuan/dibagi.txt", "operation": "move",
    }).status_code == 403
    browser.cookies.clear()
    assert browser.get(API + "/files/download", params=params).status_code == 401
    upstream.account = "bob"
    bob = login(browser, upstream)
    assert browser.get(API + "/files/download", params={"path": "khusus é.txt"}).status_code == 404
    other = {**headers, "X-CSRF-Token": bob["csrf_token"]}
    assert browser.post(API + "/files/delete", headers=other, json={"path": "khusus é.txt"}).status_code == 404
    assert upstream.operations == []
