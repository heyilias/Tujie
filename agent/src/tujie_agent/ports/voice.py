from __future__ import annotations

import contextvars
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Protocol

from tujie_agent.contracts import Language

URGENT: contextvars.ContextVar[bool] = contextvars.ContextVar("tujie_voice_urgent", default=False)
"""Set while the clip being asked for is heard first (the opening line): an engine that makes one
clip at a time (Kokoro, on the CPU) makes it before the clips already waiting."""


@contextmanager
def urgent_voice() -> Iterator[None]:
    token = URGENT.set(True)
    try:
        yield
    finally:
        URGENT.reset(token)


@dataclass(frozen=True)
class SpokenWord:
    """One word of a clip: when it starts, and its characters [start, end) in the spoken text."""

    ms: int
    start: int
    end: int


@dataclass(frozen=True)
class SpeechClip:
    audio: bytes
    mime_type: str
    duration_ms: int
    words: tuple[SpokenWord, ...] = ()
    """Word timings: reported by the engine (Windows and Edge voices) or estimated (Qwen)."""
    engine: str = ""
    """Which engine of the voice chain spoke it, for the trace."""


class TtsEngine(Protocol):
    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        """Speaks one narration segment."""
        ...


class AsrEngine(Protocol):
    async def transcribe(self, audio: bytes, mime_type: str) -> tuple[str, Language]:
        """Returns the recognised text and its language.

        `mime_type` is what the recorder produced (the app sends e.g. "audio/webm").
        """
        ...
