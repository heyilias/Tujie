"""SQLite memory: one file per user, only extracted text, never
screenshots. Migrations are numbered and run in order at startup."""

from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

from tujie_agent.contracts import GlossaryEntry, Spec

_MIGRATIONS = [
    """
    CREATE TABLE glossary (
        document_id TEXT NOT NULL,
        en TEXT NOT NULL,
        zh TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 1,
        first_seen REAL NOT NULL,
        PRIMARY KEY (document_id, en)
    );
    CREATE TABLE cache (
        key TEXT PRIMARY KEY,
        spec_json TEXT NOT NULL,
        created_at REAL NOT NULL,
        hits INTEGER NOT NULL DEFAULT 0
    );
    """,
]


class SqliteDatabase:
    """One connection shared by the repositories, guarded by a lock (calls are short)."""

    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.conn = sqlite3.connect(str(path), check_same_thread=False)
        self._migrate()

    def _migrate(self) -> None:
        with self.lock:
            version = int(self.conn.execute("PRAGMA user_version").fetchone()[0])
            for number, script in enumerate(_MIGRATIONS[version:], start=version + 1):
                self.conn.executescript(script)
                self.conn.execute(f"PRAGMA user_version = {number}")
            self.conn.commit()


class SqliteGlossary:
    def __init__(self, db: SqliteDatabase) -> None:
        self._db = db

    def add(self, document_id: str, entries: list[GlossaryEntry]) -> None:
        with self._db.lock:
            for entry in entries:
                self._db.conn.execute(
                    """INSERT INTO glossary (document_id, en, zh, first_seen) VALUES (?, ?, ?, ?)
                       ON CONFLICT (document_id, en) DO UPDATE SET
                       zh = excluded.zh, count = count + 1""",
                    (document_id, entry.en.lower(), entry.zh, time.time()),
                )
            self._db.conn.commit()

    def list(self, document_id: str) -> list[GlossaryEntry]:
        with self._db.lock:
            rows = self._db.conn.execute(
                "SELECT en, zh FROM glossary WHERE document_id = ? ORDER BY first_seen, en",
                (document_id,),
            ).fetchall()
        return [GlossaryEntry(en=en, zh=zh) for en, zh in rows]

    def clear(self, document_id: str | None = None) -> None:
        with self._db.lock:
            if document_id is None:
                self._db.conn.execute("DELETE FROM glossary")
            else:
                self._db.conn.execute("DELETE FROM glossary WHERE document_id = ?", (document_id,))
            self._db.conn.commit()


class SqliteCache:
    def __init__(self, db: SqliteDatabase) -> None:
        self._db = db

    def get(self, key: str) -> Spec | None:
        with self._db.lock:
            row = self._db.conn.execute(
                "SELECT spec_json FROM cache WHERE key = ?", (key,)
            ).fetchone()
            if row is None:
                return None
            self._db.conn.execute("UPDATE cache SET hits = hits + 1 WHERE key = ?", (key,))
            self._db.conn.commit()
        return Spec.model_validate_json(row[0])

    def put(self, key: str, spec: Spec) -> None:
        with self._db.lock:
            self._db.conn.execute(
                "INSERT OR REPLACE INTO cache (key, spec_json, created_at) VALUES (?, ?, ?)",
                (key, spec.model_dump_json(), time.time()),
            )
            self._db.conn.commit()
