"""The Kokoro voice in the chain. The model itself is exercised only when its files are there."""

from pathlib import Path

import pytest

from tujie_agent.adapters.voice import KokoroTts, kokoro_available
from tujie_agent.config import AGENT_DIR, load_settings
from tujie_agent.container import voice_chain

MODEL_DIR = AGENT_DIR / "models" / "kokoro"


def test_kokoro_backs_up_edge_before_windows_and_a_failed_voice_stays_out() -> None:
    settings = load_settings(AGENT_DIR / "config.yaml")
    chain = settings.voice.tts_chain
    assert chain.index("edge") < chain.index("kokoro") < chain.index("windows")
    assert settings.voice.tts_cooldown_s >= 300  # no flipping back mid-explanation


def test_without_its_model_files_kokoro_is_left_out(tmp_path: Path) -> None:
    assert not kokoro_available(tmp_path)


@pytest.mark.skipif(not kokoro_available(MODEL_DIR), reason="Kokoro model files not downloaded")
async def test_kokoro_speaks_english_and_chinese_offline() -> None:
    tts = KokoroTts(MODEL_DIR)
    for text, language in (("The forward pass.", "en"), ("前馈网络", "zh")):
        clip = await tts.synthesize(text, language)  # type: ignore[arg-type]
        assert clip.mime_type == "audio/wav" and clip.audio[:4] == b"RIFF"
        assert clip.duration_ms > 300 and clip.words


@pytest.mark.skipif(not kokoro_available(MODEL_DIR), reason="Kokoro model files not downloaded")
def test_the_chain_has_kokoro_when_it_is_installed() -> None:
    chain = voice_chain(load_settings(AGENT_DIR / "config.yaml"))
    assert chain is not None and "kokoro" in chain.names  # type: ignore[attr-defined]


async def test_the_opening_line_is_voiced_before_the_clips_already_waiting(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import asyncio
    import threading

    import numpy as np

    from tujie_agent.ports.voice import urgent_voice

    tts = KokoroTts(tmp_path)
    spoken: list[str] = []

    queued = threading.Event()

    def speak(text: str, language: str) -> tuple[object, int]:
        queued.wait(5)  # "busy" is still being spoken while the others ask
        spoken.append(text)
        return np.zeros(2400, dtype=np.float32), 24000

    monkeypatch.setattr(tts, "_speak", speak)

    async def urgent(text: str) -> None:
        with urgent_voice():
            await tts.synthesize(text, "en")

    first = asyncio.create_task(tts.synthesize("busy", "en"))
    await asyncio.sleep(0)  # "busy" holds the voice
    waiting = [asyncio.create_task(tts.synthesize(f"quote {i}", "en")) for i in range(2)]
    await asyncio.sleep(0)
    opening = asyncio.create_task(urgent("opening line"))
    await asyncio.sleep(0)
    queued.set()
    await asyncio.gather(first, *waiting, opening)
    assert spoken == ["busy", "opening line", "quote 0", "quote 1"]
