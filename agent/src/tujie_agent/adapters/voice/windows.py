"""Windows' built-in voices (Windows.Media.SpeechSynthesis): local, free, with word timings.

Each clip comes back as WAV with the start time of every word and where that word is in the
text, which is what lets the glass light up the words on screen as they are spoken. Voices are
those installed in Windows (Settings → Time & language → Speech); English and Chinese ones ship
with Windows 10/11.
"""

from __future__ import annotations

import importlib
import io
import logging
import wave
from collections.abc import Mapping
from typing import Any

from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.ports.voice import SpeechClip, SpokenWord

log = logging.getLogger(__name__)

_LANGUAGE_TAGS: dict[Language, str] = {"zh": "zh", "en": "en"}


def _winrt(module: str) -> Any:
    return importlib.import_module(f"winrt.windows.{module}")


def windows_voices_available() -> bool:
    try:
        synthesis = _winrt("media.speechsynthesis")
    except ImportError:
        return False
    return bool(list(synthesis.SpeechSynthesizer.all_voices))


def wav_duration_ms(audio: bytes) -> int:
    with wave.open(io.BytesIO(audio)) as wav:
        frames: int = wav.getnframes()
        rate: int = wav.getframerate()
    return round(frames * 1000 / rate)


def utf16_to_index(text: str) -> list[int]:
    """Maps a UTF-16 offset (what Windows reports) to a Python string index."""
    out: list[int] = []
    for index, char in enumerate(text):
        out.extend([index] * (2 if ord(char) > 0xFFFF else 1))
    out.append(len(text))
    return out


def spoken_words(text: str, cues: list[tuple[int, int, int]]) -> tuple[SpokenWord, ...]:
    """Word cues (start ms, first UTF-16 offset, last UTF-16 offset inclusive) → SpokenWords."""
    to_index = utf16_to_index(text)
    last = len(to_index) - 1
    words = []
    for ms, first, final in cues:
        start, end = to_index[min(first, last)], to_index[min(final + 1, last)]
        if end > start:
            words.append(SpokenWord(ms=max(ms, 0), start=start, end=end))
    return tuple(words)


class WindowsTts:
    """Speaks with an installed Windows voice for the language; satisfies TtsEngine."""

    def __init__(self, voices: Mapping[Language, str], rate: float = 1.0) -> None:
        self._wanted = voices
        self._rate = rate
        self._voices: dict[str, Any] | None = None

    def _voice_for(self, language: Language) -> Any:
        if self._voices is None:
            synthesis = _winrt("media.speechsynthesis")
            installed = list(synthesis.SpeechSynthesizer.all_voices)
            chosen: dict[str, Any] = {}
            for lang, tag in _LANGUAGE_TAGS.items():
                of_language = [v for v in installed if v.language.lower().startswith(tag)]
                wanted = self._wanted.get(lang, "")
                named = [v for v in of_language if wanted and v.display_name.startswith(wanted)]
                if named or of_language:
                    chosen[lang] = (named or of_language)[0]
            log.info("Windows voices: %s", {k: v.display_name for k, v in chosen.items()})
            self._voices = chosen
        voice = self._voices.get(language) or next(iter(self._voices.values()), None)
        if voice is None:
            raise ModelUnavailableError("no Windows voice is installed")
        return voice

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        synthesis, core = _winrt("media.speechsynthesis"), _winrt("media.core")
        streams = _winrt("storage.streams")
        try:
            synthesizer = synthesis.SpeechSynthesizer()
            synthesizer.voice = self._voice_for(language)
            synthesizer.options.include_word_boundary_metadata = True
            synthesizer.options.speaking_rate = self._rate
            stream = await synthesizer.synthesize_text_to_stream_async(text)
            size = stream.size
            reader = streams.DataReader(stream.get_input_stream_at(0))
            await reader.load_async(size)
            audio = bytearray(size)
            reader.read_bytes(audio)
            cues: list[tuple[int, int, int]] = []
            for track in stream.timed_metadata_tracks:
                if track.id != "SpeechWord":
                    continue
                for item in track.cues:
                    cue = item.as_(core.SpeechCue)
                    ms = int(cue.start_time.total_seconds() * 1000)
                    cues.append((ms, cue.start_position_in_input, cue.end_position_in_input))
        except ModelUnavailableError:
            raise
        except Exception as error:
            raise ModelUnavailableError(f"Windows voice failed: {error}") from error
        clip = bytes(audio)
        return SpeechClip(clip, "audio/wav", wav_duration_ms(clip), spoken_words(text, cues))
