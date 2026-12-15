from collections import deque
from dataclasses import dataclass, field
from hashlib import sha256
from secrets import token_urlsafe
from time import monotonic

from .errors import Problem
from .schemas import CurrentUser, Profile


def opaque_id() -> str:
    return token_urlsafe(32)


def key(value: str) -> bytes:
    return sha256(value.encode()).digest()


@dataclass(frozen=True)
class Credential:
    login_name: str = field(repr=False)
    app_password: str = field(repr=False)


@dataclass
class Flow:
    origin: str
    poll_path: str
    poll_token: str = field(repr=False)
    expires_at: float
    csrf: str = field(default_factory=opaque_id, repr=False)
    next_poll: float = 0
    busy: bool = False
    cancelled: bool = False


@dataclass
class Session:
    origin: str
    credential: Credential = field(repr=False)
    profile: Profile = field(repr=False)
    expires_at: float
    csrf: str = field(default_factory=opaque_id, repr=False)
    cache_scope: str = field(default_factory=opaque_id)
    file_writes: deque[float] = field(default_factory=deque, repr=False)

    def current(self) -> CurrentUser:
        return CurrentUser(user=self.profile, csrf_token=self.csrf, cache_scope=self.cache_scope)


class SessionStore:
    """Bounded, process-local storage for one worker."""

    def __init__(self):
        self.flows: dict[bytes, Flow] = {}
        self.sessions: dict[bytes, Session] = {}
        self.starts: deque[tuple[float, str]] = deque()

    def permit_start(self, peer: str, now: float) -> None:
        self.flows = {k: v for k, v in self.flows.items() if v.busy or v.expires_at > now}
        while self.starts and self.starts[0][0] <= now - 60:
            self.starts.popleft()
        if len(self.starts) >= 40 or sum(client == peer for _, client in self.starts) >= 8 or len(self.flows) >= 64:
            raise Problem(429, "rate_limited", 60)
        self.starts.append((now, peer))

    def create_flow(self, flow: Flow) -> str:
        if len(self.flows) >= 64:
            raise Problem(429, "rate_limited", 60)
        token = opaque_id()
        self.flows[key(token)] = flow
        return token

    def create_session(self, session: Session) -> str:
        if len(self.sessions) >= 128:
            raise Problem(503, "session_capacity")
        token = opaque_id()
        self.sessions[key(token)] = session
        return token

    def expired_sessions(self, limit: int) -> list[Credential]:
        expired = [k for k, session in self.sessions.items() if session.expires_at <= monotonic()]
        return [self.sessions.pop(k).credential for k in expired[:limit]]
