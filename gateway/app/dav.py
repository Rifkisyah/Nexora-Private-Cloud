from email.utils import parsedate_to_datetime
from urllib.parse import quote, unquote, urlsplit
from xml.etree.ElementTree import Element, ParseError
from xml.sax.saxutils import escape

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

from .errors import Problem
from .nextcloud import Nextcloud
from .schemas import FileListing, FileNode, Quota
from .sessions import Session

DAV = "{DAV:}"
OC = "{http://owncloud.org/ns}"
NC = "{http://nextcloud.org/ns}"
NAMESPACES = 'xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns"'
METADATA = """<d:prop>
<d:resourcetype/><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/><d:getetag/>
<oc:fileid/><oc:permissions/><oc:favorite/><oc:owner-display-name/><oc:share-types/><nc:has-preview/>
<nc:hide-download/><nc:is-mount-root/>
</d:prop>"""
FILE_XML = f"<d:propfind {NAMESPACES}>{METADATA}</d:propfind>"
QUOTA_XML = f"""<d:propfind {NAMESPACES}><d:prop>
<d:quota-available-bytes/><d:quota-used-bytes/>
</d:prop></d:propfind>"""
FAVORITES_XML = f"""<oc:filter-files {NAMESPACES}>{METADATA}
<oc:filter-rules><oc:favorite>1</oc:favorite></oc:filter-rules></oc:filter-files>"""


def segments(path: str) -> tuple[str, ...]:
    if not path:
        return ()
    parts = tuple(path.split("/"))
    if any(
        part in {"", ".", ".."} or "\\" in part
        or any(ord(c) < 32 or ord(c) == 127 or 0xD800 <= ord(c) <= 0xDFFF for c in part)
        for part in parts
    ):
        raise Problem(400, "invalid_file_path")
    return parts


def dav_url(user_id: str, path: tuple[str, ...]) -> str:
    return "/remote.php/dav/files/" + "/".join(quote(part, safe="") for part in (user_id, *path)) + ("/" if not path else "")


def href_parts(href: str, origin: str, user_id: str, collection: str = "files") -> tuple[str, ...] | None:
    try:
        url = urlsplit(href)
        if url.query or url.fragment or (url.netloc or url.scheme) and f"{url.scheme}://{url.netloc}" != origin:
            return None
        prefix = f"/remote.php/dav/{collection}/"
        if not url.path.startswith(prefix):
            return None
        raw = url.path.removeprefix(prefix).removesuffix("/")
        parts = tuple(unquote(part, errors="strict") for part in raw.split("/"))
        if parts[0] == user_id and segments("/".join(parts)) == parts:
            return parts[1:]
    except (ValueError, Problem):
        return None
    return None


def parse_multistatus(
    body: bytes, origin: str, user_id: str, collection: str = "files",
) -> dict[tuple[str, ...], dict[str, Element]]:
    try:
        root = ElementTree.fromstring(body, forbid_dtd=True)
    except (ParseError, DefusedXmlException, LookupError, ValueError):
        raise Problem(502, "dav_response_invalid") from None
    if root.tag != DAV + "multistatus":
        raise Problem(502, "dav_response_invalid")
    result = {}
    for entry in root.findall(DAV + "response"):
        href = href_parts(entry.findtext(DAV + "href", ""), origin, user_id, collection)
        if href is None:
            continue
        properties = {}
        for propstat in entry.findall(DAV + "propstat"):
            status = propstat.findtext(DAV + "status", "").split()
            prop = propstat.find(DAV + "prop")
            if len(status) >= 2 and status[1] == "200" and prop is not None:
                properties.update((node.tag, node) for node in prop)
        if properties:
            result[href] = properties
    return result


def text(properties: dict[str, Element], name: str) -> str | None:
    prop = properties.get(name)
    return prop.text if prop is not None else None


def number(value: str | None) -> int | None:
    try:
        return int(value) if value is not None and len(value) <= 20 else None
    except ValueError:
        return None


def positive(value: str | None) -> int | None:
    parsed = number(value)
    return parsed if parsed is not None and parsed >= 0 else None


def boolean(value: str | None) -> bool | None:
    if value in {"true", "1"}:
        return True
    if value in {"false", "0"}:
        return False
    return None


def modified_iso(value: str | None) -> str | None:
    if value:
        try:
            return parsedate_to_datetime(value).isoformat()
        except (TypeError, ValueError, OverflowError):
            pass
    return None


def node(path: tuple[str, ...], properties: dict[str, Element]) -> FileNode:
    get = lambda name: text(properties, name)
    kind = properties.get(DAV + "resourcetype")
    is_folder = kind is not None and kind.find(DAV + "collection") is not None
    share_types = properties.get(OC + "share-types")
    permissions = get(OC + "permissions")
    shared = bool(share_types.findall(OC + "share-type")) if share_types is not None else None
    if permissions and "S" in permissions:
        shared = True
    return FileNode(
        path="/".join(path), name=path[-1] if path else "", is_folder=is_folder,
        id=get(OC + "fileid"), size=None if is_folder else positive(get(DAV + "getcontentlength")),
        mime_type=get(DAV + "getcontenttype"), modified=modified_iso(get(DAV + "getlastmodified")),
        etag=get(DAV + "getetag"), permissions=permissions, favorite=boolean(get(OC + "favorite")),
        owner=get(OC + "owner-display-name"), has_preview=boolean(get(NC + "has-preview")), shared=shared,
        hide_download=boolean(get(NC + "hide-download")), is_mount_root=boolean(get(NC + "is-mount-root")),
    )


def quota_from(properties: dict[str, Element]) -> Quota:
    used = positive(text(properties, DAV + "quota-used-bytes"))
    available = number(text(properties, DAV + "quota-available-bytes"))
    if available is None or available < 0:
        state = {-1: "uncomputed", -3: "unlimited"}.get(available, "unknown")
        return Quota(state=state, used=used)
    total = used + available if used is not None else None
    return Quota(
        state="limited", used=used, available=available, total=total,
        percentage=round(used / total * 100, 1) if total and used is not None else None,
    )


class Dav:
    def __init__(self, upstream: Nextcloud):
        self.upstream = upstream

    async def search(self, session: Session, term: str | None) -> list[FileNode]:
        if term is None:
            condition = "<d:not><d:is-collection/></d:not>"
            order = "<d:getlastmodified/></d:prop><d:descending/>"
        else:
            literal = escape("%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%")
            condition = f"<d:like><d:prop><d:displayname/></d:prop><d:literal>{literal}</d:literal></d:like>"
            order = "<d:displayname/></d:prop><d:ascending/>"
        user = quote(session.profile.id, safe="")
        xml = f"""<d:searchrequest {NAMESPACES}><d:basicsearch>
          <d:select>{METADATA}</d:select>
          <d:from><d:scope><d:href>/files/{user}</d:href><d:depth>infinity</d:depth></d:scope></d:from>
          <d:where>{condition}</d:where>
          <d:orderby><d:order><d:prop>{order}</d:order></d:orderby>
          <d:limit><d:nresults>100</d:nresults></d:limit>
        </d:basicsearch></d:searchrequest>"""
        status, body, _ = await self.upstream.request(
            "SEARCH", "/remote.php/dav/", credential=session.credential, accepted=(207, 405, 501),
            headers={"Content-Type": "application/xml; charset=utf-8"}, content=xml, limit=4 * 1024 * 1024,
        )
        if status != 207:
            raise Problem(501, "search_unavailable")
        entries = parse_multistatus(body, self.upstream.settings.upstream, session.profile.id)
        return [node(path, props) for path, props in entries.items() if path][:100]

    async def read(self, session: Session, path: tuple[str, ...], depth: str, xml: str, method: str = "PROPFIND"):
        user_id = session.profile.id
        accepted = (207, 405, 501) if method == "REPORT" else (207,)
        status, body, _ = await self.upstream.request(
            method, dav_url(user_id, path), credential=session.credential, accepted=accepted, limit=8 * 1024 * 1024,
            headers={"Depth": depth, "Content-Type": "application/xml; charset=utf-8"}, content=xml,
        )
        if status != 207:
            raise Problem(501, "favorites_unavailable")
        return parse_multistatus(body, self.upstream.settings.upstream, user_id)

    async def listing(self, session: Session, path: str) -> FileListing:
        parent = segments(path)
        entries = await self.read(session, parent, "1", FILE_XML)
        if parent not in entries:
            raise Problem(404, "file_not_found")
        folder = node(parent, entries[parent])
        if not folder.is_folder:
            raise Problem(400, "not_a_folder")
        children = [
            node(parts, properties) for parts, properties in entries.items()
            if parts[:-1] == parent and len(parts) == len(parent) + 1
        ]
        children.sort(key=lambda file: (not file.is_folder, file.name.casefold(), file.path))
        return FileListing(path=path, files=children, folder=folder)

    async def metadata(self, session: Session, path: str) -> FileNode:
        key = segments(path)
        entries = await self.read(session, key, "0", FILE_XML)
        if key not in entries:
            raise Problem(404, "file_not_found")
        return node(key, entries[key])

    async def quota(self, session: Session) -> Quota:
        entries = await self.read(session, (), "0", QUOTA_XML)
        return quota_from(entries.get((), {}))

    async def favorites(self, session: Session) -> list[FileNode]:
        entries = await self.read(session, (), "0", FAVORITES_XML, "REPORT")
        return [node(parts, properties) for parts, properties in entries.items() if parts]
