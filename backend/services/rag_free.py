"""Small local semantic index for the free hosted notebook."""

import heapq
import os
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from functools import lru_cache

import numpy as np

from services.file_service import read_project_files_with_content
from services.workspace import current_workspace

CHUNK_SIZE = 1000
CHUNK_OVERLAP = 200
MAX_CHUNKS = 3000


def index_path():
    return current_workspace.get().directory / "semantic-index.sqlite3"


@dataclass
class Chunk:
    page_content: str
    metadata: dict[str, str]


@lru_cache(maxsize=1)
def get_embeddings():
    from fastembed import TextEmbedding

    return TextEmbedding(
        model_name="BAAI/bge-small-en-v1.5",
        cache_dir=os.environ.get("HF_HOME"),
        threads=1,
    )


def clear_vector_store():
    index_path().unlink(missing_ok=True)


def build_vector_store():
    files = read_project_files_with_content()
    passages = []
    for file in files:
        content = file["content"]
        for start in range(0, len(content), CHUNK_SIZE - CHUNK_OVERLAP):
            text = content[start:start + CHUNK_SIZE].strip()
            if text:
                passages.append((file["path"], text))
                if len(passages) > MAX_CHUNKS:
                    raise ValueError("This project is too large for the free notebook. Upload a smaller source ZIP.")
            if start + CHUNK_SIZE >= len(content):
                break

    if not passages:
        raise ValueError("No source files are available to index.")

    model = get_embeddings()
    index = index_path()
    index.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(index)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS chunks (source TEXT, content TEXT, vector BLOB)")
        db.execute("DELETE FROM chunks")
        vectors = model.embed((text for _, text in passages), batch_size=4)
        db.executemany("INSERT INTO chunks VALUES (?, ?, ?)", (
            (source, text, np.asarray(vector, dtype=np.float32).tobytes())
            for (source, text), vector in zip(passages, vectors, strict=True)
        ))
    return {"total_files": len(files), "total_chunks": len(passages)}


def is_project_indexed():
    index = index_path()
    if not index.is_file():
        return False
    with closing(sqlite3.connect(index)) as db:
        table = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chunks'").fetchone()
        return bool(table and db.execute("SELECT 1 FROM chunks LIMIT 1").fetchone())


def search_relevant_chunks(query, k=4):
    model = get_embeddings()
    vector = np.asarray(next(model.query_embed(query)), dtype=np.float32)
    with closing(sqlite3.connect(index_path())) as db:
        cursor = db.execute("SELECT source, content, vector FROM chunks")
        ranked = heapq.nlargest(k, cursor, key=lambda row: float(
            np.dot(vector, np.frombuffer(row[2], dtype=np.float32))
        ))
    return [Chunk(text, {"source": source}) for source, text, _ in ranked]
