"""Serve the notebook and isolate API state by browser session."""

import asyncio
import os
import re
import secrets
import shutil
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from main import app as api
from services.workspace import Workspace, current_workspace


STATIC_DIR = Path(os.environ["CODEMENTOR_STATIC_DIR"]).resolve()
ROOT = Path(os.environ["CODEMENTOR_DATA_DIR"])
ROOT.mkdir(parents=True, exist_ok=True)
WORKSPACE_ROOT = Path(tempfile.mkdtemp(prefix="browser-", dir=ROOT))
COOKIE = "codementor_workspace"
WORKSPACE_TTL = 3600
MAX_WORKSPACES = 24
FRONTEND_ORIGIN = os.environ.get("CODEMENTOR_FRONTEND_ORIGIN", "").rstrip("/")
workspaces = {}
processing = asyncio.Lock()
hosted = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@hosted.middleware("http")
async def use_browser_workspace(request: Request, call_next):
    path = request.url.path
    if path == "/api/health":
        return JSONResponse({"status": "success", "message": "Backend Connected Successfully"})
    if request.method == "HEAD" or (path != "/" and not path.startswith("/api/")):
        return await call_next(request)
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        if request.headers.get("sec-fetch-site") == "cross-site" or (
            origin and origin != FRONTEND_ORIGIN and
            urlsplit(origin).netloc.lower() != request.headers.get("host", "").lower()
        ):
            return JSONResponse({"detail": "Cross-origin request denied."}, status_code=403)

    now = time.monotonic()
    expired = [key for key, value in workspaces.items()
               if not value.connections and now - value.last_used > WORKSPACE_TTL]
    expired_directories = [workspaces.pop(key).directory for key in expired]
    for directory in expired_directories:
        await asyncio.to_thread(shutil.rmtree, directory, ignore_errors=True)

    session_id = request.cookies.get(COOKIE, "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", session_id):
        if request.method != "GET":
            return JSONResponse({"detail": "Reload to start a browser workspace."}, status_code=409)
        session_id = secrets.token_urlsafe(32)
    workspace = workspaces.get(session_id)
    if workspace is None:
        workspace = Workspace(WORKSPACE_ROOT / session_id)
        if path in {"/api/upload-zip", "/api/import-github"}:
            if len(workspaces) >= MAX_WORKSPACES:
                return JSONResponse({"detail": "All free workspace slots are in use. Try again shortly."}, status_code=503)
            workspaces[session_id] = workspace

    workspace.connections += 1
    token = current_workspace.set(workspace)
    try:
        async with workspace.lock:
            if path in {"/api/index-project", "/api/upload-zip", "/api/import-github"}:
                if processing.locked():
                    return JSONResponse({"detail": "Another project is being processed. Try again shortly."}, status_code=429)
                async with processing:
                    response = await call_next(request)
            else:
                response = await call_next(request)
    finally:
        workspace.last_used = time.monotonic()
        workspace.connections -= 1
        current_workspace.reset(token)
    response.set_cookie(COOKIE, session_id, httponly=True, secure=True, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return response


@hosted.get("/")
@hosted.head("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


hosted.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"))
hosted.mount("/", api)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(hosted, host="0.0.0.0", port=int(os.environ.get("PORT", "10000")))
