from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Profile(BaseModel):
    id: str
    display_name: str
    email: str | None = None
    enabled: bool | None = None
    is_admin: bool = False


class CurrentUser(BaseModel):
    user: Profile
    csrf_token: str
    cache_scope: str


class LoginStart(BaseModel):
    login_url: str
    csrf_token: str
    expires_in: int
    poll_after: int


class LoginPoll(BaseModel):
    state: Literal["pending", "authorized", "cancelled", "expired"]
    session: CurrentUser | None = None


class Logout(BaseModel):
    revoked: bool


class ServerStatus(BaseModel):
    available: bool
    version: str | None = None


class FileNode(BaseModel):
    id: str | None = None
    path: str
    name: str
    is_folder: bool
    size: int | None = None
    mime_type: str | None = None
    modified: str | None = None
    etag: str | None = None
    permissions: str | None = None
    favorite: bool | None = None
    owner: str | None = None
    has_preview: bool | None = None
    shared: bool | None = None
    hide_download: bool | None = None
    is_mount_root: bool | None = None


class FileListing(BaseModel):
    path: str
    files: list[FileNode]
    folder: FileNode | None = None


class FileAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(max_length=2048)


class CreateFolder(FileAction):
    ensure: bool = False


class VersionedFile(FileAction):
    source_etag: str | None = Field(default=None, max_length=202)


class TransferFile(VersionedFile):
    destination: str = Field(max_length=2048)
    operation: Literal["move", "copy"]


class SetFavorite(FileAction):
    favorite: bool


class FileActionResult(BaseModel):
    ok: Literal[True] = True


class UploadLimits(BaseModel):
    max_bytes: int
    threshold_bytes: int
    chunking: bool


class Quota(BaseModel):
    state: Literal["limited", "unlimited", "unknown", "uncomputed"]
    used: int | None = None
    available: int | None = None
    total: int | None = None
    percentage: float | None = None


class Dashboard(BaseModel):
    quota: Quota
    root_count: int
    root_favorites: list[FileNode]
    recent: list[FileNode]


class TrashItem(BaseModel):
    id: str
    name: str
    original_location: str | None
    deleted: str | None
    is_folder: bool


class FileVersion(BaseModel):
    id: str
    modified: str
    size: int | None
    label: str | None


class RestoreTrash(BaseModel):
    id: str = Field(min_length=1, max_length=255)


class RestoreVersion(BaseModel):
    path: str = Field(min_length=1, max_length=2048)
    version: str = Field(pattern=r"^[0-9]{1,12}$")


class Share(BaseModel):
    id: int
    kind: int
    path: str
    recipient: str | None = None
    owner: str | None = None
    link: str | None = None
    writable: bool
    manageable: bool


class CreateShare(BaseModel):
    path: str = Field(min_length=1, max_length=2048)
    kind: Literal["user", "team", "room", "link"]
    recipient: str = Field(default="", max_length=255)
    writable: bool = False
    password: str = Field(default="", max_length=255)


class ShareId(BaseModel):
    id: int = Field(gt=0, le=2**53 - 1)


class UpdateShare(ShareId):
    writable: bool
