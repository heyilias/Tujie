"""Microsoft Edge's neural voices (the `edge-tts` package): natural speech, free, with the start
time of every word, which the glass uses to light the words up as they are spoken.

Each clip is MP3 (24 kHz, 48 kbps mono). It needs the network (speech.platform.bing.com); when
that is slow or down, the voice chain moves on to the next engine.
"""

from __future__ import annotations

import asyncio
import math
import time
from collections.abc import AsyncIterator, Callable, Mapping
from typing import Any

from tujie_agent.adapters.voice.audio import mp3_duration_ms
from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.voice import SpeechClip, SpokenWord

TICKS_PER_MS = 10_000  # WordBoundary offsets are in 100 ns ticks

DEFAULT_VOICES: dict[Language, str] = {
    "en": "en-US-AvaMultilingualNeural",
    "zh": "zh-CN-XiaoxiaoNeural",
}

Stream = Callable[[str, str, str], AsyncIterator[dict[str, Any]]]


def _edge_stream(first_byte_s: float) -> Stream:
    def stream(text: str, voice: str, rate: str) -> AsyncIterator[dict[str, Any]]:
        import edge_tts  # imported here: the agent starts (and the tests run) without it

        communicate = edge_tts.Communicate(
            text,
            voice,
            rate=rate,
            boundary="WordBoundary",
            connect_timeout=math.ceil(first_byte_s),
            receive_timeout=15,
            max_retries=0,
        )
        chunks: AsyncIterator[Any] = communicate.stream()  # TTSChunk: a TypedDict
        return chunks

    return stream


def edge_available() -> bool:
    try:
        import edge_tts  # noqa: F401
    except ImportError:
        return False
    return True


def word_marks(text: str, boundaries: list[tuple[int, str]]) -> tuple[SpokenWord, ...]:
    """(ms, word) boundaries → SpokenWords with the word's place in `text`, found in order (a
    boundary whose word is not in the text, such as an expanded number, is skipped)."""
    words, cursor = [], 0
    for ms, word in boundaries:
        at = text.find(word, cursor) if word else -1
        if at < 0:
            continue
        words.append(SpokenWord(ms=max(ms, 0), start=at, end=at + len(word)))
        cursor = at + len(word)
    return tuple(words)


class EdgeTts:
    """Satisfies TtsEngine. `rate` is Edge's ("-5%": a little slower than normal, for teaching).
    A clip whose first audio takes longer than `first_byte_s` fails, so the chain moves on."""

    def __init__(
        self,
        voices: Mapping[Language, str] | None = None,
        rate: str = "-5%",
        first_byte_s: float = 5.0,
        total_s: float = 20.0,
        stream: Stream | None = None,
    ) -> None:
        self._voices = {**DEFAULT_VOICES, **(voices or {})}
        self._rate = rate
        self._first_byte_s = first_byte_s
        self._total_s = total_s
        self._stream = stream or _edge_stream(first_byte_s)

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        voice = self._voices[language]
        audio = bytearray()
        boundaries: list[tuple[int, str]] = []
        started = time.perf_counter()
        try:
            chunks = aiter(self._stream(text, voice, self._rate))
            while True:
                limit = self._first_byte_s if not audio else self._total_s
                left = limit - (time.perf_counter() - started)
                try:
                    chunk = await asyncio.wait_for(anext(chunks), timeout=max(left, 0.001))
                except StopAsyncIteration:
                    break
                if chunk.get("type") == "audio":
                    audio += chunk.get("data") or b""
                elif chunk.get("type") == "WordBoundary":
                    boundaries.append((int(chunk["offset"]) // TICKS_PER_MS, str(chunk["text"])))
        except TimeoutError as error:
            when = "no audio within" if not audio else "longer than"
            limit = self._first_byte_s if not audio else self._total_s
            raise ModelTimeoutError(f"Edge voice {voice}: {when} {limit:g} s") from error
        except Exception as error:  # network, protocol, no audio received
            raise ModelUnavailableError(f"Edge voice {voice} failed: {error}") from error
        if not audio:
            raise ModelUnavailableError(f"Edge voice {voice} sent no audio")
        clip = bytes(audio)
        words = word_marks(text, boundaries)
        return SpeechClip(clip, "audio/mpeg", mp3_duration_ms(clip), words, engine="edge")
