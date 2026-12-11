"""The neural voice adapters with fakes (no network): MP3 length from frame headers, streamed
WAV made whole, Edge's WordBoundary events as word marks, its first-byte limit, and marks
estimated for an engine that reports none."""

from __future__ import annotations

import asyncio
import json
import struct
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest

from tujie_agent.adapters.voice import pcm_to_wav
from tujie_agent.adapters.voice.audio import estimated_words, mp3_duration_ms, whole_wav
from tujie_agent.adapters.voice.chain import TtsChain
from tujie_agent.adapters.voice.edge import EdgeTts, word_marks
from tujie_agent.adapters.voice.speech_api import SpeechApiTts
from tujie_agent.config import Settings
from tujie_agent.container import voice_chain
from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.voice import SpeechClip

# One MPEG-2 Layer III frame at 24 kHz, 48 kbps, mono (what Edge sends): 144 bytes, 24 ms.
FRAME = bytes([0xFF, 0xF3, 0x64, 0xC4]) + bytes(140)


def mp3(frames: int, id3: bool = False) -> bytes:
    tag = b"ID3\x04\x00\x00\x00\x00\x00\x0a" + bytes(10) if id3 else b""
    return tag + FRAME * frames


def test_mp3_length_comes_from_its_frames() -> None:
    assert mp3_duration_ms(mp3(50)) == 1200
    assert mp3_duration_ms(mp3(50, id3=True)) == 1200  # an ID3 tag is skipped
    assert mp3_duration_ms(b"not audio") == 0


def test_a_streamed_wav_gets_its_real_sizes() -> None:
    pcm = b"\x01\x00" * 24000  # one second at 24 kHz, 16-bit mono
    wav = bytearray(pcm_to_wav(pcm, 24000))
    wav[4:8] = wav[40:44] = struct.pack("<I", 0x7FFFFFFF)  # what a streaming server writes
    fixed = whole_wav(bytes(wav))
    assert fixed is not None
    audio, ms = fixed
    assert ms == 1000 and audio == pcm_to_wav(pcm, 24000)
    assert whole_wav(mp3(3)) is None


def test_estimated_marks_spread_the_words_over_the_clip() -> None:
    text = "Scale keeps softmax soft"
    words = estimated_words(text, 2080)
    assert [text[w.start : w.end] for w in words] == ["Scale", "keeps", "softmax", "soft"]
    starts = [w.ms for w in words]
    assert starts == sorted(starts) and starts[0] == 80 and starts[-1] < 2080
    chinese = estimated_words("缩放让分布更平", 1000)
    assert len(chinese) == 7  # one mark per character


def test_word_boundaries_are_found_in_the_text_in_order() -> None:
    text = "The scale, then the softmax."
    marks = word_marks(text, [(100, "The"), (300, "scale"), (900, "the"), (1100, "softmax")])
    assert [(m.ms, text[m.start : m.end]) for m in marks] == [
        (100, "The"),
        (300, "scale"),
        (900, "the"),
        (1100, "softmax"),
    ]
    assert word_marks("2 cats", [(0, "two"), (200, "cats")])[0].start == 2  # "two" skipped


def _fake_stream(chunks: list[dict[str, Any]], delay_s: float = 0.0) -> Any:
    def stream(text: str, voice: str, rate: str) -> AsyncIterator[dict[str, Any]]:
        async def gen() -> AsyncIterator[dict[str, Any]]:
            await asyncio.sleep(delay_s)
            for chunk in chunks:
                yield chunk

        return gen()

    return stream


async def test_edge_clip_carries_mp3_its_length_and_word_marks() -> None:
    chunks = [
        {"type": "WordBoundary", "offset": 1_000_000, "duration": 1, "text": "Scale"},
        {"type": "audio", "data": mp3(25)},
        {"type": "WordBoundary", "offset": 5_000_000, "duration": 1, "text": "matters"},
        {"type": "audio", "data": mp3(25)},
    ]
    clip = await EdgeTts(stream=_fake_stream(chunks)).synthesize("Scale matters", "en")
    assert (clip.mime_type, clip.duration_ms, clip.engine) == ("audio/mpeg", 1200, "edge")
    assert [(w.ms, w.start, w.end) for w in clip.words] == [(100, 0, 5), (500, 6, 13)]


async def test_edge_fails_fast_without_a_first_byte_and_on_errors() -> None:
    slow = EdgeTts(first_byte_s=0.05, stream=_fake_stream([{"type": "audio", "data": b"x"}], 2))
    with pytest.raises(ModelTimeoutError):
        await slow.synthesize("hello", "en")

    def broken(text: str, voice: str, rate: str) -> AsyncIterator[dict[str, Any]]:
        raise OSError("no route to speech.platform.bing.com")

    with pytest.raises(ModelUnavailableError):
        await EdgeTts(stream=broken).synthesize("hello", "en")
    with pytest.raises(ModelUnavailableError):
        await EdgeTts(stream=_fake_stream([])).synthesize("hello", "en")  # no audio at all


# --- the Qwen voice over OpenDev's /audio/speech ---------------------------------------------


def _speech(handler: Any, first_byte_s: float = 8.0) -> SpeechApiTts:
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return SpeechApiTts(
        base_url="https://proxy.test/v1/", api_key="k", http=http, first_byte_s=first_byte_s
    )


async def test_qwen_speech_makes_the_streamed_wav_whole_and_estimates_marks() -> None:
    sent: list[httpx.Request] = []
    wav = bytearray(pcm_to_wav(b"\0\0" * 24000, 24000))
    wav[4:8] = wav[40:44] = struct.pack("<I", 0x7FFFFFFF)

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(200, content=bytes(wav), headers={"content-type": "audio/mpeg"})

    clip = await _speech(handler).synthesize("缩放让分布更平", "zh")
    [request] = sent
    assert str(request.url) == "https://proxy.test/v1/audio/speech"
    assert request.headers["authorization"] == "Bearer k"
    body = json.loads(request.content)
    assert body == {"model": "qwen3-tts-flash", "input": "缩放让分布更平", "voice": "Cherry"}
    assert (clip.mime_type, clip.duration_ms, clip.engine) == ("audio/wav", 1000, "qwen_opendev")
    assert len(clip.words) == 7 and clip.words[0].ms == 80


async def test_qwen_speech_failures_are_typed() -> None:
    def overloaded(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"error": "upstream overloaded"})

    with pytest.raises(ModelUnavailableError):
        await _speech(overloaded).synthesize("hello", "en")

    async def slow(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(2)
        return httpx.Response(200, content=mp3(10))

    with pytest.raises(ModelTimeoutError):
        await _speech(slow, first_byte_s=0.05).synthesize("hello", "en")

    def mpeg(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=mp3(50))

    clip = await _speech(mpeg).synthesize("hi", "en")
    assert (clip.mime_type, clip.duration_ms) == ("audio/mpeg", 1200)


# --- the chain ---------------------------------------------------------------------------------


class _Voice:
    def __init__(self, name: str, fail: bool = False) -> None:
        self.name, self.fail, self.calls = name, fail, 0

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        self.calls += 1
        if self.fail:
            raise ModelTimeoutError(f"{self.name}: no audio in time")
        return SpeechClip(b"x", "audio/mpeg", 500)


async def test_the_chain_falls_through_and_names_the_engine() -> None:
    edge, qwen, windows = _Voice("edge", fail=True), _Voice("qwen"), _Voice("windows")
    now = [0.0]
    chain = TtsChain(
        [("edge", edge), ("qwen_opendev", qwen), ("windows", windows)],
        cooldown_s=30,
        clock=lambda: now[0],
    )
    clip = await chain.synthesize("hello", "en")
    assert clip.engine == "qwen_opendev" and (edge.calls, qwen.calls, windows.calls) == (1, 1, 0)
    await chain.synthesize("again", "en")
    assert edge.calls == 1  # edge is cooling down: no second wait on it
    now[0] = 31
    edge.fail = False
    assert (await chain.synthesize("later", "en")).engine == "edge"


async def test_when_every_voice_fails_the_clip_fails() -> None:
    chain = TtsChain([("edge", _Voice("edge", fail=True)), ("windows", _Voice("w", fail=True))])
    with pytest.raises(ModelUnavailableError, match="every voice failed"):
        await chain.synthesize("hello", "en")
    with pytest.raises(ModelUnavailableError):  # all cooling down: tried anyway
        await chain.synthesize("hello", "en")


def test_config_builds_the_voice_chain_from_what_is_available(
    claude_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert claude_settings.voice.tts_chain == ["edge", "kokoro", "windows"]
    # The Qwen voice, when a chain names it, needs the OpenDev key.
    voice = claude_settings.voice.model_copy(update={"tts_chain": ["edge", "qwen_opendev"]})
    settings = claude_settings.model_copy(update={"voice": voice})
    monkeypatch.setenv("OPENDEV_BASE_URL", "https://proxy.test/v1")
    monkeypatch.setenv("OPENDEV_API_KEY", "k")
    chain = voice_chain(settings)
    assert isinstance(chain, TtsChain) and chain.names[:2] == ["edge", "qwen_opendev"]
    monkeypatch.setenv("OPENDEV_API_KEY", "")
    without_key = voice_chain(settings)
    assert isinstance(without_key, TtsChain) and "qwen_opendev" not in without_key.names
