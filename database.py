"""SQLite storage and matching for consented face embeddings."""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Iterable

import numpy as np


class FaceDatabase:
    """Stores normalized InsightFace embeddings as float32 blobs."""

    def __init__(self, path: str | Path = "faces.sqlite3") -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=15)
        conn.row_factory = sqlite3.Row
        return conn

    def _initialize(self) -> None:
        with self._connect() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS faces (
                face_id TEXT PRIMARY KEY, name TEXT NOT NULL, relationship TEXT NOT NULL,
                embedding BLOB NOT NULL, dimension INTEGER NOT NULL, created_at TEXT NOT NULL
            )""")

    @staticmethod
    def normalize(embedding: Iterable[float]) -> np.ndarray:
        vector = np.asarray(embedding, dtype=np.float32).reshape(-1)
        norm = float(np.linalg.norm(vector))
        if not np.isfinite(vector).all() or norm <= 1e-12:
            raise ValueError("Embedding must be finite and non-zero")
        return vector / norm

    def register(self, name: str, relationship: str, embedding: Iterable[float]) -> dict:
        """Create the next permanent FACE_XXX ID and store the embedding."""
        vector = self.normalize(embedding)
        if not name.strip() or not relationship.strip():
            raise ValueError("Name and relationship are required")
        with self._connect() as conn:
            # Serialize ID allocation so concurrent registrations cannot collide.
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT COALESCE(MAX(CAST(SUBSTR(face_id, 6) AS INTEGER)), 0) AS max_id FROM faces"
            ).fetchone()
            next_id = int(row["max_id"]) + 1
            face_id = f"FACE_{next_id:03d}"
            conn.execute("INSERT INTO faces VALUES (?, ?, ?, ?, ?, datetime('now'))",
                         (face_id, name.strip(), relationship.strip(), vector.tobytes(), vector.size))
        return {"face_id": face_id, "name": name.strip(), "relationship": relationship.strip()}

    def all_faces(self) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute("SELECT face_id,name,relationship,embedding,dimension FROM faces ORDER BY face_id").fetchall()
        return [{"face_id": r["face_id"], "name": r["name"], "relationship": r["relationship"],
                 "embedding": np.frombuffer(r["embedding"], dtype=np.float32, count=r["dimension"]).copy()}
                for r in rows]

    def match(self, embedding: Iterable[float], threshold: float = 0.50) -> dict | None:
        query = self.normalize(embedding)
        best, best_score = None, -1.0
        for face in self.all_faces():
            stored = face["embedding"]
            if stored.size != query.size:
                continue
            score = float(np.dot(query, stored))  # normalized vectors => cosine similarity
            if score > best_score:
                best, best_score = face, score
        if best is None or best_score < threshold:
            return None
        return {k: best[k] for k in ("face_id", "name", "relationship")} | {"similarity": best_score}
