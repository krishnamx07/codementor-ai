"""Serve the built notebook and its API behind single-user authentication."""

import base64
import binascii
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from main import app as api


STATIC_DIR = Path(os.environ["CODEMENTOR_STATIC_DIR"]).resolve()
PASSWORD = os.environ.get("CODEMENTOR_PASSWORD", "")
if len(PASSWORD) < 16:
    raise RuntimeError("Set CODEMENTOR_PASSWORD to a password of at least 16 characters.")

EXPECTED = ("codementor:" + PASSWORD).encode("utf-8")
hosted = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@hosted.middleware("http")
async def require_owner(request: Request, call_next):
    if request.method == "GET" and request.url.path == "/api/health":
        return JSONResponse({"status": "success", "message": "Backend Connected Successfully"})

    scheme, _, credentials = request.headers.get("authorization", "").partition(" ")
    try:
        decoded = base64.b64decode(credentials, validate=True)
    except (binascii.Error, ValueError):
        decoded = b""
    if scheme.lower() != "basic" or not secrets.compare_digest(decoded, EXPECTED):
        return JSONResponse(
            {"detail": "Sign in to open this notebook."},
            status_code=401,
            headers={"WWW-Authenticate": 'Basic realm="CodeMentor", charset="UTF-8"'},
        )

    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        if request.headers.get("sec-fetch-site") == "cross-site" or (
            origin and urlsplit(origin).netloc.lower() != request.headers.get("host", "").lower()
        ):
            return JSONResponse({"detail": "Cross-origin request denied."}, status_code=403)

    response = await call_next(request)
    if not request.url.path.startswith("/assets/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@hosted.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


hosted.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"))
hosted.mount("/", api)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(hosted, host="0.0.0.0", port=int(os.environ.get("PORT", "10000")))
