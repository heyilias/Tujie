"""Small audio helpers for the TTS adapters, with no audio library: the length of an MP3 (from
its frame headers), a streamed WAV made whole, and word marks spread over a clip for engines
that report no word timings.

The app plays each clip with an HTML <audio> element (Chromium), so MP3 and WAV both play as
they are; nothing is transcoded.
"""

from __future__ import annotations

import re
import struct

from tujie_agent.ports.voice import SpokenWord

# MPEG audio Layer III: kbps by bitrate index, for MPEG-1 and for MPEG-2 / 2.5.
_KBPS = {
    1: (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320),
    2: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
}
_RATES = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}


def _skip_id3(data: bytes) -> int:
    if data[:3] != b"ID3" or len(data) < 10:
        return 0
    size = 0
    for byte in data[6:10]:  # a "syncsafe" integer: 7 bits a byte
        size = (size << 7) | (byte & 0x7F)
    return 10 + size


def mp3_duration_ms(data: bytes) -> int:
    """The length of an MP3 (Layer III) by walking its frames; 0 if none are found."""
    pos, samples, rate = _skip_id3(data), 0, 0
    while pos + 4 <= len(data):
        b1, b2 = data[pos + 1], data[pos + 2]
        version, layer = (b1 >> 3) & 0b11, (b1 >> 1) & 0b11
        if data[pos] != 0xFF or (b1 & 0xE0) != 0xE0 or version == 1 or layer != 1:
            pos += 1  # not a Layer III frame header: resync
            continue
        bitrate_index, rate_index = b2 >> 4, (b2 >> 2) & 0b11
        if bitrate_index in (0, 15) or rate_index == 3:
            pos += 1
            continue
        kbps = _KBPS[1 if version == 3 else 2][bitrate_index]
        rate = _RATES[version][rate_index]
        per_frame = 1152 if version == 3 else 576
        length = per_frame // 8 * kbps * 1000 // rate + ((b2 >> 1) & 1)
        samples += per_frame
        pos += max(length, 1)
    return round(samples * 1000 / rate) if rate else 0


def whole_wav(data: bytes) -> tuple[bytes, int] | None:
    """A WAV as a streaming server sends it (its sizes left at a placeholder) rewritten with
    the real sizes, and its length in ms; None if it is not PCM WAV."""
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return None
    pos, fmt = 12, None
    while pos + 8 <= len(data):
        kind, size = data[pos : pos + 4], struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        body = pos + 8
        if kind == b"fmt ":
            fmt = struct.unpack("<HHIIHH", data[body : body + 16])
        elif kind == b"data" and fmt is not None:
            _, channels, rate, _, block, bits = fmt
            pcm = data[body : body + min(size, len(data) - body)]
            pcm = pcm[: len(pcm) - len(pcm) % block] if block else pcm
            header = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE"
            header += b"fmt " + struct.pack(
                "<IHHIIHH", 16, 1, channels, rate, rate * block, block, bits
            )
            wav = header + b"data" + struct.pack("<I", len(pcm)) + pcm
            return wav, round(len(pcm) * 1000 / (rate * block)) if rate and block else 0
        pos = body + size + (size & 1)
    return None


_TOKEN = re.compile(r"[㐀-鿿豈-﫿]|[^\s㐀-鿿豈-﫿]+")
LEAD_MS = 80
"""Engines start a clip with a short silence."""


def estimated_words(text: str, duration_ms: int) -> tuple[SpokenWord, ...]:
    """Word marks for an engine that reports none: each word (each Chinese character) starts
    in proportion to the characters spoken before it. Close enough for the glass to follow."""
    tokens = [(m.start(), m.end()) for m in _TOKEN.finditer(text)]
    total = sum(end - start + 1 for start, end in tokens)
    if not tokens or duration_ms <= LEAD_MS:
        return ()
    span, done, words = duration_ms - LEAD_MS, 0, []
    for start, end in tokens:
        words.append(SpokenWord(ms=LEAD_MS + span * done // total, start=start, end=end))
        done += end - start + 1
    return tuple(words)
