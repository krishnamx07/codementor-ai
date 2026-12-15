"""Request-local notebook state for a single Render worker."""

import asyncio
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
import time


@dataclass
class Workspace:
    directory: Path
    history: list = field(default_factory=list)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    last_used: float = field(default_factory=time.monotonic)
    connections: int = 0


current_workspace: ContextVar[Workspace] = ContextVar("current_workspace")
