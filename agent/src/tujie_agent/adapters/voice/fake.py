"""Scripted voice engines for tests and offline development. Satisfy the voice ports."""

from __future__ import annotations

from tujie_agent.adapters.voice.dashscope import pcm_to_wav
from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.ports.voice import SpeechClip


class FakeAsr:
    def __init__(self, text: str = "举个例子", language: Language = "zh") -> None:
        self._text = text
        self._language = language
        self.calls: list[tuple[bytes, str]] = []

    async def transcribe(self, audio: bytes, mime_type: str) -> tuple[str, Language]:
        self.calls.append((audio, mime_type))
        return self._text, self._language


class FakeTts:
    """Returns 100 ms of silence per call; `fail=True` makes every call fail."""

    def __init__(self, fail: bool = False) -> None:
        self._fail = fail
        self.calls: list[tuple[str, Language]] = []

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        self.calls.append((text, language))
        if self._fail:
            raise ModelUnavailableError("fake TTS is down")
        return SpeechClip(pcm_to_wav(b"\0\0" * 1600, 16000), "audio/wav", 100)
