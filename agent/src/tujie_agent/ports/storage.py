from __future__ import annotations

from typing import Protocol

from tujie_agent.contracts import GlossaryEntry, Spec


class CacheRepo(Protocol):
    def get(self, key: str) -> Spec | None: ...

    def put(self, key: str, spec: Spec) -> None: ...


class GlossaryRepo(Protocol):
    def add(self, document_id: str, entries: list[GlossaryEntry]) -> None: ...

    def list(self, document_id: str) -> list[GlossaryEntry]: ...

    def clear(self, document_id: str | None = None) -> None: ...


class AudioRepo(Protocol):
    """Narration clips waiting to be played. The API serves a clip at `/audio/{audio_id}`, which
    is the relative URL an `audio` event carries."""

    def put(self, audio: bytes, mime_type: str) -> str:
        """Stores a clip and returns its id."""
        ...

    def get(self, audio_id: str) -> tuple[bytes, str] | None:
        """Returns (bytes, mime type), or None if the id is unknown or expired."""
        ...
