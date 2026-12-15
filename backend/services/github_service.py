import re
import shutil
import tempfile
from urllib.error import URLError
from urllib.request import urlopen
import zipfile

from services.file_service import MAX_ARCHIVE_SIZE, clear_workspace, extract_zip, workspace_directory


def is_valid_github_url(url):
    pattern = r"^https://github\.com/[\w.-]+/[\w.-]+(\.git)?/?$"
    return bool(re.match(pattern, url.strip()))


def clone_github_repo(repo_url):
    repo_url = repo_url.strip()

    if not is_valid_github_url(repo_url):
        raise ValueError(
            "Invalid GitHub URL. Use this format: https://github.com/user/repo"
        )

    repository = repo_url.removeprefix("https://github.com/").rstrip("/").removesuffix(".git")
    try:
        with tempfile.TemporaryFile() as archive, urlopen(
            f"https://codeload.github.com/{repository}/zip/HEAD", timeout=15
        ) as response:
            size = 0
            while chunk := response.read(65536):
                size += len(chunk)
                if size > MAX_ARCHIVE_SIZE:
                    raise ValueError("This repository archive exceeds 8 MB. Upload a smaller source ZIP.")
                archive.write(chunk)
            archive.seek(0)
            clear_workspace()
            extract_zip(archive)
    except (URLError, TimeoutError, zipfile.BadZipFile):
        raise ValueError("Unable to download the public GitHub repository.") from None

    directory = workspace_directory()
    entries = list(directory.iterdir())
    if len(entries) == 1 and entries[0].is_dir():
        for item in entries[0].iterdir():
            shutil.move(item, directory / item.name)
        entries[0].rmdir()
