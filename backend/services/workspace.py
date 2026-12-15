"""Request-local notebook state for a single Render worker."""

import asyncio
from collections import deque
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
import time
from threading import Lock


@dataclass
class Workspace:
    directory: Path
    history: list = field(default_factory=list)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    last_used: float = field(default_factory=time.monotonic)
    connections: int = 0
    chat_requests: deque = field(default_factory=deque)


current_workspace: ContextVar[Workspace] = ContextVar("current_workspace")
service_requests = deque()
chat_limit_lock = Lock()


def reserve_chat_request():
    now = time.monotonic()
    browser_requests = current_workspace.get().chat_requests
    with chat_limit_lock:
        for requests, interval in ((browser_requests, 60), (service_requests, 86400)):
            while requests and now - requests[0] >= interval:
                requests.popleft()
        if len(browser_requests) >= 6 or len(service_requests) >= 240:
            return False
        if sum(now - request < 60 for request in service_requests) >= 18:
            return False
        browser_requests.append(now)
        service_requests.append(now)
        return True
