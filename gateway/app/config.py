import os
import ssl
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator, model_validator

APP_PREFIX = "/nexora-cloud"
API = f"{APP_PREFIX}/api/v1"
MIB = 1024 * 1024


def https_origin(value: str) -> str:
    url = urlsplit(value)
    if (
        url.scheme != "https" or not url.hostname or url.username is not None
        or url.path not in ("", "/") or url.query or url.fragment
        or url.netloc != url.netloc.lower()
        or url.netloc.endswith(":")
        or (url.port is not None and not 1 <= url.port <= 65535)
        or any(char.isspace() or char in "\\%@" for char in url.netloc)
    ):
        raise ValueError("Expected a canonical HTTPS origin")
    return f"https://{url.netloc}"


class Settings(BaseModel):
    upstream: str
    origins: frozenset[str]
    ca_file: str | None = None
    session_seconds: int = Field(default=28800, ge=1, le=86400)
    flow_seconds: int = Field(default=600, ge=1, le=1100)
    poll_seconds: int = Field(default=3, ge=1, le=15)
    dist: str | None = None
    registration_enabled: bool = False
    upload_max_bytes: int = Field(default=1024 * MIB, ge=10 * MIB, le=1024 * MIB)
    upload_threshold_bytes: int = Field(default=100 * MIB, ge=10 * MIB, le=100 * MIB)
    upload_chunk_bytes: int = Field(default=10 * MIB, ge=5 * MIB, le=16 * MIB)
    upload_chunking: bool = True

    @model_validator(mode="after")
    def check_upload_limits(self):
        if self.upload_chunk_bytes > self.upload_threshold_bytes or self.upload_threshold_bytes > self.upload_max_bytes:
            raise ValueError("Expected chunk size <= threshold <= upload limit")
        return self

    @field_validator("upstream")
    @classmethod
    def check_upstream(cls, value: str) -> str:
        return https_origin(value)

    @field_validator("origins")
    @classmethod
    def check_origins(cls, values: frozenset[str]) -> frozenset[str]:
        if not values:
            raise ValueError("At least one application origin is required")
        return frozenset(https_origin(value) for value in values)

    def tls(self) -> ssl.SSLContext:
        context = ssl.create_default_context()
        if self.ca_file:
            context.load_verify_locations(cafile=self.ca_file)
        return context

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            upstream=os.environ["NEXORA_UPSTREAM"],
            origins=frozenset(os.environ["NEXORA_ORIGINS"].split(",")),
            ca_file=os.getenv("NEXORA_CA_FILE"),
            dist=os.getenv("NEXORA_DIST"),
            registration_enabled=os.getenv("NEXORA_REGISTRATION_ENABLED", "false"),
            upload_max_bytes=int(os.getenv("NEXORA_UPLOAD_MAX_BYTES", str(1024 * MIB))),
            upload_threshold_bytes=int(os.getenv("NEXORA_UPLOAD_THRESHOLD_BYTES", str(100 * MIB))),
            upload_chunk_bytes=int(os.getenv("NEXORA_UPLOAD_CHUNK_BYTES", str(10 * MIB))),
            upload_chunking=os.getenv("NEXORA_UPLOAD_CHUNKING", "true"),
        )
