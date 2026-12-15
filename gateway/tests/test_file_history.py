import asyncio
from types import SimpleNamespace

import pytest

from gateway.app.errors import Problem
from gateway.app.file_history import FileHistory
from gateway.app.schemas import FileNode

ORIGIN = "https://upstream.test"
FILE_ID = "42"
CURRENT = "1767268800"
HISTORICAL = "1767265200"


def test_versions_exclude_live_file_and_other_accounts(monkeypatch):
    async def request(method, route, **kwargs):
        assert method == "PROPFIND"
        assert route == "/remote.php/dav/versions/alice/versions/42"

        def entry(user, version):
            return f"""<d:response><d:href>/remote.php/dav/versions/{user}/versions/42/{version}</d:href>
            <d:propstat><d:prop><d:getcontentlength>5</d:getcontentlength><nc:version-label>Review</nc:version-label>
            </d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>"""

        xml = f"""<d:multistatus xmlns:d="DAV:" xmlns:nc="http://nextcloud.org/ns">
        {entry("alice", CURRENT)}{entry("alice", HISTORICAL)}{entry("bob", "1767250000")}
        </d:multistatus>"""
        return 207, xml.encode(), "application/xml"

    async def metadata(session, path):
        return FileNode(
            id=FILE_ID, path=path, name="Draft.txt", is_folder=False,
            permissions="GW", modified="2026-01-01T12:00:00+00:00",
        )

    history = FileHistory(SimpleNamespace(settings=SimpleNamespace(upstream=ORIGIN), request=request))
    monkeypatch.setattr(history, "metadata", metadata)
    session = SimpleNamespace(profile=SimpleNamespace(id="alice"), credential=None)
    versions = asyncio.run(history.versions(session, "Draft.txt"))
    assert [(item.id, item.label) for item in versions] == [(HISTORICAL, "Review")]

    with pytest.raises(Problem) as error:
        asyncio.run(history.restore_version(session, "Draft.txt", CURRENT))
    assert error.value.status == 409
