"""Speech with word timings: the Windows voice adapter, and how its spoken words are matched to
the words on screen."""

from __future__ import annotations

import io
import wave

import pytest

from tests.conftest import offline_container
from tests.test_live_pipeline import ATTENTION_SPEC, NARRATION, ROUTE_FLOW, _replies, _request, _run
from tests.test_pipeline import _with_steps
from tujie_agent.adapters.voice import FakeTts
from tujie_agent.adapters.voice.windows import (
    WindowsTts,
    spoken_words,
    utf16_to_index,
    wav_duration_ms,
    windows_voices_available,
)
from tujie_agent.config import Settings
from tujie_agent.container import Adapters
from tujie_agent.contracts import AudioEvent, GroundedWord, ScriptSegment
from tujie_agent.pipeline.steps.narrate import Segment, clips_from_script, word_marks
from tujie_agent.pipeline.words import join_words, word_spans
from tujie_agent.ports.voice import SpokenWord

real_voice = pytest.mark.skipif(
    not windows_voices_available(), reason="no Windows voice is installed"
)


def _wav(ms: int, rate: int = 16000) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(b"\0\0" * (rate * ms // 1000))
    return out.getvalue()


def test_wav_duration_comes_from_the_header() -> None:
    assert wav_duration_ms(_wav(1250)) == 1250


def test_windows_cues_become_python_character_ranges() -> None:
    # Windows counts UTF-16 units and gives the last character, not one past it.
    assert spoken_words("a sum", [(100, 0, 0), (450, 2, 4)]) == (
        SpokenWord(100, 0, 1),
        SpokenWord(450, 2, 5),
    )
    text = "𝑥 equals"  # the math x is two UTF-16 units, one Python character
    assert utf16_to_index(text)[:4] == [0, 0, 1, 2]
    assert spoken_words(text, [(0, 0, 1), (300, 3, 8)]) == (
        SpokenWord(0, 0, 1),
        SpokenWord(300, 2, 8),
    )


def test_screen_words_have_known_places_in_the_read_text() -> None:
    words = ["weighted", "sum", "注", "意", "力", "GPU"]
    text = join_words(words)
    assert text == "weighted sum注意力GPU"
    assert [text[a:b] for a, b in word_spans(words)] == words


def test_spoken_words_point_at_the_screen_words_they_cover() -> None:
    screen = ("weighted", "sum", "注", "意", "力")
    clip = Segment("e1", join_words(list(screen)), "en", "read", screen)
    spoken = (SpokenWord(0, 0, 8), SpokenWord(400, 9, 12), SpokenWord(700, 12, 15))
    marks = word_marks(clip, spoken)
    assert [m.words for m in marks] == [[0], [1], [2, 3, 4]]
    say = Segment("e1", "It adds them up.", "en", "say")
    assert word_marks(say, (SpokenWord(0, 0, 2),))[0].words == []


def test_the_script_becomes_read_then_say_clips_in_the_explanations_language() -> None:
    script = [
        ScriptSegment(
            element_id="e1",
            read="weighted sum",
            read_language="en",
            say="加权求和",
            note="求和",
            words=[
                GroundedWord(text="weighted", box=[0, 0, 5, 5]),
                GroundedWord(text="sum", box=[6, 0, 5, 5]),
            ],
        ),
        ScriptSegment(element_id="e2", read="", say="新增的说明", note="说明"),
    ]
    # Explained in Chinese: the English source words are not read aloud, every line is Chinese.
    clips = clips_from_script(script, "zh")
    assert [(c.element_id, c.part, c.language) for c in clips] == [
        ("e1", "say", "zh"),
        ("e2", "say", "zh"),
    ]
    # Explained in English: they are, with their on-screen words for the marks.
    clips = clips_from_script(script, "en")
    assert [(c.element_id, c.part, c.language) for c in clips] == [
        ("e1", "read", "en"),
        ("e1", "say", "en"),
        ("e2", "say", "en"),
    ]
    assert clips[0].screen_words == ("weighted", "sum")


async def test_without_a_script_the_narrator_model_writes_the_segments(
    live_settings: Settings,
) -> None:
    steps = ["ingest", "route", "fill", "check", "publish", "narrate"]
    settings = _with_steps(live_settings, steps)
    replies = _replies(settings, router=[ROUTE_FLOW, NARRATION], filler=[ATTENTION_SPEC])
    tts = FakeTts()
    container, _ = offline_container(settings, replies, Adapters(tts=tts))
    recorder, _ = await _run(container, _request())
    audio = [e for e in recorder.events if isinstance(e, AudioEvent)]
    assert [e.element_id for e in audio] == ["e1", "e2", "e3", "e4"]
    assert all(e.part is None for e in audio)
    assert ("segment 1", "en") in tts.calls


@real_voice
async def test_a_windows_voice_speaks_english_and_chinese_with_word_timings() -> None:
    tts = WindowsTts({"en": "Microsoft Zira", "zh": "Microsoft Huihui"})
    english = "a weighted sum of the values"
    clip = await tts.synthesize(english, "en")
    assert clip.mime_type == "audio/wav" and clip.audio[:4] == b"RIFF"
    assert 800 < clip.duration_ms < 5000
    assert [english[w.start : w.end] for w in clip.words] == english.split()
    starts = [w.ms for w in clip.words]
    assert starts == sorted(starts) and starts[-1] < clip.duration_ms

    chinese = "注意力机制计算加权求和"
    clip = await tts.synthesize(chinese, "zh")
    spoken = "".join(chinese[w.start : w.end] for w in clip.words)
    assert spoken == chinese and len(clip.words) >= 4
