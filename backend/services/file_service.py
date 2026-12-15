import os
import stat
import shutil
import zipfile

from services.workspace import current_workspace


def workspace_directory():
    return current_workspace.get().directory / "source"

IGNORE_DIRS = {
    "node_modules", ".git", "venv", "env", ".venv",
    "__pycache__", "dist", "build", ".next", "target",
    ".idea", ".vscode", "coverage",
}

ALLOWED_EXTENSIONS = {
    ".py", ".js", ".jsx", ".ts", ".tsx",
    ".java", ".c", ".cpp", ".h", ".hpp",
    ".go", ".rb", ".php", ".cs", ".rs",
    ".kt", ".swift", ".html", ".css",
    ".json", ".md", ".txt", ".yml", ".yaml",
}

MAX_FILE_SIZE = 500000
MAX_ARCHIVE_SIZE = 8 * 1024 * 1024
MAX_EXTRACTED_SIZE = 24 * 1024 * 1024


def remove_readonly(func, path, exc_info):
    os.chmod(path, stat.S_IWRITE)
    func(path)


def clear_workspace():
    directory = workspace_directory()
    if directory.exists():
        shutil.rmtree(directory, onerror=remove_readonly)

    directory.mkdir(parents=True, exist_ok=True)


def extract_zip(zip_path):
    with zipfile.ZipFile(zip_path, "r") as zip_file:
        entries = zip_file.infolist()
        if len(entries) > 4000 or sum(entry.file_size for entry in entries) > MAX_EXTRACTED_SIZE:
            raise ValueError("The archive is too large after extraction.")
        zip_file.extractall(workspace_directory())


def is_allowed_file(file_path):
    ext = os.path.splitext(file_path)[1].lower()

    if ext not in ALLOWED_EXTENSIONS or os.path.islink(file_path) or os.path.basename(file_path).startswith(".env"):
        return False

    try:
        return os.path.getsize(file_path) <= MAX_FILE_SIZE
    except OSError:
        return False


def _get_files(include_content=False):
    files_data = []
    directory = workspace_directory()

    for root, dirs, files in os.walk(directory):
        dirs[:] = [d for d in dirs if d not in IGNORE_DIRS]

        for file in files:
            full_path = os.path.join(root, file)

            if not is_allowed_file(full_path):
                continue

            try:
                with open(full_path, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
            except:
                continue

            relative_path = os.path.relpath(full_path, directory)
            relative_path = relative_path.replace("\\", "/")

            if include_content:
                if content.strip():
                    files_data.append({
                        "path": relative_path,
                        "content": content,
                    })
            else:
                files_data.append({
                    "path": relative_path,
                    "size_bytes": os.path.getsize(full_path),
                    "lines": len(content.splitlines()),
                })

    return files_data


def read_project_files():
    return _get_files()


def read_project_files_with_content():
    return _get_files(include_content=True)
