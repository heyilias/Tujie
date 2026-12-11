"""Kokoro (82M, multilingual, int8 ONNX): a natural voice that runs on the CPU, offline, free.

The `kokoro` extra installs it (`uv sync --extra kokoro`); the model and the voice pack are two
files (kokoro-v1.0.int8.onnx, voices-v1.0.bin) from the kokoro-onnx release, in `model_dir`.
Chinese goes through misaki's Chinese G2P (English words inside it through Kokoro's own
English phonemizer); English through Kokoro's. On a laptop CPU it speaks about twice as fast as
real time (Dec 12: 6 s of English in 2.9 s). It reports no word timings, so they are estimated.

It makes one clip at a time (two at once only share the same CPU), in the order asked, except
that a clip asked for under `urgent_voice()` (the opening line) goes before those waiting.
`warm()` loads the model and the Chinese G2P ahead of the first request.
"""

from __future__ import annotations

import asyncio
import contextlib
import heapq
import importlib
import itertools
import logging
import threading
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from tujie_agent.adapters.voice.audio import estimated_words
from tujie_agent.adapters.voice.dashscope import pcm_to_wav
from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.ports.voice import URGENT, SpeechClip

log = logging.getLogger(__name__)

MODEL_FILE = "kokoro-v1.0.int8.onnx"
VOICES_FILE = "voices-v1.0.bin"
DEFAULT_VOICES: dict[str, str] = {"en": "af_heart", "zh": "zf_xiaoxiao"}


def kokoro_available(model_dir: Path) -> bool:
    """The package is installed and both model files are in `model_dir`."""
    try:
        importlib.import_module("kokoro_onnx")
    except ImportError:
        return False
    return (model_dir / MODEL_FILE).is_file() and (model_dir / VOICES_FILE).is_file()


class KokoroTts:
    """Satisfies TtsEngine. The model loads on first use (about a second) and is shared."""

    def __init__(
        self, model_dir: Path, voices: Mapping[str, str] | None = None, speed: float = 1.0
    ) -> None:
        self._model_dir = model_dir
        self._voices: dict[str, str] = {**DEFAULT_VOICES, **dict(voices or {})}
        self._speed = speed
        self._kokoro: Any = None
        self._zh_g2p: Any = None
        self._lock = threading.Lock()  # one ONNX session: one clip at a time
        self._warmed = False
        self._busy = False
        self._waiting: list[tuple[int, int, asyncio.Future[None]]] = []
        self._order = itertools.count()

    async def _turn(self) -> None:
        """Waits until this clip is next: urgent clips first, then in the order asked."""
        if not self._busy:
            self._busy = True
            return
        future: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        heapq.heappush(self._waiting, (0 if URGENT.get() else 1, next(self._order), future))
        try:
            await future
        except asyncio.CancelledError:
            if future.done() and not future.cancelled():
                self._next()  # it was this clip's turn: pass it on
            raise

    def _next(self) -> None:
        while self._waiting:
            _, _, future = heapq.heappop(self._waiting)
            if not future.done():
                future.set_result(None)
                return
        self._busy = False

    def warm(self) -> None:
        """Loads the model (and the Chinese G2P) and speaks a word, so the first clip is quick."""
        if self._warmed:  # warm() runs again when the app opens: once is enough
            return
        with self._lock:
            kokoro = self._load()
            kokoro.create("Ready.", voice=self._voices["en"], lang="en-us")
            self._warmed = True
            with contextlib.suppress(ImportError):
                self._chinese_phonemes("准备好了")

    def _load(self) -> Any:
        if self._kokoro is None:
            kokoro_onnx = importlib.import_module("kokoro_onnx")
            self._kokoro = kokoro_onnx.Kokoro(
                str(self._model_dir / MODEL_FILE), str(self._model_dir / VOICES_FILE)
            )
        return self._kokoro

    def _chinese_phonemes(self, text: str) -> str:
        if self._zh_g2p is None:
            zh = importlib.import_module("misaki.zh")
            kokoro = self._load()
            self._zh_g2p = zh.ZHG2P(
                en_callable=lambda words: kokoro.tokenizer.phonemize(words, "en-us")
            )
        phonemes, _ = self._zh_g2p(text)
        return str(phonemes)

    def _speak(self, text: str, language: Language) -> Any:
        """(samples, sample rate) from Kokoro."""
        with self._lock:
            kokoro = self._load()
            voice = self._voices.get(language, DEFAULT_VOICES[language])
            if language == "zh":
                try:
                    phonemes = self._chinese_phonemes(text)
                except ImportError:
                    return kokoro.create(text, voice=voice, speed=self._speed, lang="cmn")
                return kokoro.create(phonemes, voice=voice, speed=self._speed, is_phonemes=True)
            return kokoro.create(text, voice=voice, speed=self._speed, lang="en-us")

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        if not text.strip():
            raise ModelUnavailableError("Kokoro: nothing to say")
        await self._turn()
        try:
            samples, rate = await asyncio.to_thread(self._speak, text, language)
        except Exception as error:  # an ONNX or G2P failure: the chain moves on
            raise ModelUnavailableError(f"Kokoro: {error}") from error
        finally:
            self._next()
        np = importlib.import_module("numpy")
        pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2").tobytes()
        if not pcm:
            raise ModelUnavailableError("Kokoro returned no audio")
        duration_ms = int(len(pcm) / (rate * 2) * 1000)
        return SpeechClip(
            pcm_to_wav(pcm, rate), "audio/wav", duration_ms, estimated_words(text, duration_ms)
        )
