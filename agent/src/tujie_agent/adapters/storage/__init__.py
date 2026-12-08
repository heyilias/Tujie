"""Storage adapters: in memory (tests, offline demos) and SQLite (sqlite.py), behind the same
ports."""

from __future__ import annotations

import uuid
from collections import OrderedDict

from tujie_agent.contracts import GlossaryEntry, Spec


class InMemoryCache:
    def __init__(self) -> None:
        self._items: dict[str, Spec] = {}

    def get(self, key: str) -> Spec | None:
        return self._items.get(key)

    def put(self, key: str, spec: Spec) -> None:
        self._items[key] = spec


class InMemoryGlossary:
    def __init__(self) -> None:
        self._items: dict[str, dict[str, GlossaryEntry]] = {}

    def add(self, document_id: str, entries: list[GlossaryEntry]) -> None:
        bucket = self._items.setdefault(document_id, {})
        for entry in entries:
            bucket[entry.en.lower()] = entry

    def list(self, document_id: str) -> list[GlossaryEntry]:
        return list(self._items.get(document_id, {}).values())

    def clear(self, document_id: str | None = None) -> None:
        if document_id is None:
            self._items.clear()
        else:
            self._items.pop(document_id, None)


class InMemoryAudio:
    """Keeps the most recent `max_items` clips; older ones are dropped (they have been played)."""

    def __init__(self, max_items: int = 256) -> None:
        self._items: OrderedDict[str, tuple[bytes, str]] = OrderedDict()
        self._max = max_items

    def put(self, audio: bytes, mime_type: str) -> str:
        audio_id = uuid.uuid4().hex
        self._items[audio_id] = (audio, mime_type)
        while len(self._items) > self._max:
            self._items.popitem(last=False)
        return audio_id

    def get(self, audio_id: str) -> tuple[bytes, str] | None:
        return self._items.get(audio_id)


from tujie_agent.adapters.storage.sqlite import (  # noqa: E402
    SqliteCache,
    SqliteDatabase,
    SqliteGlossary,
)

__all__ = [
    "InMemoryAudio",
    "InMemoryCache",
    "InMemoryGlossary",
    "SqliteCache",
    "SqliteDatabase",
    "SqliteGlossary",
]
