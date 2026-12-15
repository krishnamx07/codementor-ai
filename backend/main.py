import os
import io
import shutil
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

from fastapi import FastAPI, UploadFile, File, HTTPException
from groq import AuthenticationError, RateLimitError
from services.workspace import reserve_chat_request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel
from dotenv import load_dotenv

from services.file_service import (
    MAX_ARCHIVE_SIZE,
    clear_workspace,
    extract_zip,
    read_project_files,
    workspace_directory,
)
from services.github_service import clone_github_repo
from services.rag_free import build_vector_store, clear_vector_store, is_project_indexed
from services.chat_service import (
    ask_question,
    clear_conversation_history,
    get_conversation_history,
)

load_dotenv()

app = FastAPI(title="AI Code Mentor Backend")

if os.environ.get("CODEMENTOR_HOSTED") != "1":
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
    )


class GithubImportRequest(BaseModel):
    repo_url: str


class ChatRequest(BaseModel):
    question: str


@app.get("/")
def root():
    return {"message": "AI Code Mentor Backend is running"}


@app.get("/api/health")
def health_check():
    return {"status": "success", "message": "Backend Connected Successfully"}


@app.post("/api/upload-zip")
async def upload_zip(file: UploadFile = File(...)):

    if not (file.filename or "").lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Only .zip files are allowed")

    if file.size is None or file.size > MAX_ARCHIVE_SIZE:
        raise HTTPException(status_code=413, detail="ZIP files must be 8 MB or smaller.")

    clear_vector_store()
    clear_workspace()
    clear_conversation_history()  # new project -> old chat no longer relevant

    with tempfile.NamedTemporaryFile(delete=False, suffix=".zip") as temp_zip:
        shutil.copyfileobj(file.file, temp_zip)
        temp_zip_path = temp_zip.name

    try:
        extract_zip(temp_zip_path)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to extract ZIP: {str(e)}")
    finally:
        os.remove(temp_zip_path)

    files_info = read_project_files()

    if len(files_info) == 0:
        raise HTTPException(
            status_code=400,
            detail="No readable source files found in this ZIP",
        )

    return {
        "status": "success",
        "message": "Project uploaded and extracted successfully",
        "total_files": len(files_info),
        "files": files_info,
    }


@app.post("/api/import-github")
def import_github(request: GithubImportRequest):
   
    try:
        clear_vector_store()
        clone_github_repo(request.repo_url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    clear_conversation_history()  # new project -> old chat no longer relevant

    files_info = read_project_files()

    if len(files_info) == 0:
        raise HTTPException(
            status_code=400,
            detail="No readable source files found in this repository",
        )

    return {
        "status": "success",
        "message": "Repository imported successfully",
        "total_files": len(files_info),
        "files": files_info,
    }


@app.get("/api/files")
def list_current_files():
    
    files_info = read_project_files()
    return {
        "status": "success",
        "total_files": len(files_info),
        "files": files_info,
        "indexed": bool(files_info) and is_project_indexed(),
    }


@app.get("/api/project-backup")
def project_backup():
    files = read_project_files()
    if not files:
        raise HTTPException(status_code=404, detail="No project to back up.")
    archive = io.BytesIO()
    with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
        for file in files:
            path = file["path"]
            bundle.write(workspace_directory() / path, path)
    if archive.tell() > MAX_ARCHIVE_SIZE:
        raise HTTPException(status_code=413, detail="Project is too large for browser backup.")
    return Response(archive.getvalue(), media_type="application/zip")


@app.post("/api/index-project")
def index_project():
    
    try:
        result = build_vector_store()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Indexing failed: {str(e)}",
        )

    clear_conversation_history()  # fresh index -> start chat fresh too

    return {
        "status": "success",
        "message": "Project indexed successfully",
        "total_files": result["total_files"],
        "total_chunks": result["total_chunks"],
    }


@app.post("/api/chat")
def chat(request: ChatRequest):
    
    if not request.question or not request.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty")

    if len(request.question) > 8000:
        raise HTTPException(status_code=400, detail="Use a question shorter than 8,000 characters.")

    if not is_project_indexed():
        raise HTTPException(
            status_code=400,
            detail="No project has been indexed yet. Please index a project first.",
        )

    api_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(status_code=503, detail="Chat is temporarily unavailable. The host needs to configure Groq.")
    if not reserve_chat_request():
        raise HTTPException(status_code=429, detail="The chat limit was reached. Try again later.")

    try:
        result = ask_question(request.question.strip(), api_key)
    except AuthenticationError:
        raise HTTPException(status_code=503, detail="Chat is temporarily unavailable.") from None
    except RateLimitError:
        raise HTTPException(status_code=429, detail="Chat is at capacity. Try again shortly.") from None
    except Exception:
        raise HTTPException(status_code=502, detail="Could not complete the request to Groq. Try again.") from None

    return {
        "status": "success",
        "answer": result["answer"],
        "sources": result["sources"],
    }


@app.get("/api/chat/history")
def chat_history():
    
    return {
        "status": "success",
        "history": get_conversation_history(),
    }


@app.post("/api/chat/clear")
def chat_clear():
    
    clear_conversation_history()
    return {
        "status": "success",
        "message": "Conversation history cleared",
    }
