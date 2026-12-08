"""Windows' built-in OCR (Windows.Media.Ocr): local, free, about 0.1 s a selection.

Part of Windows 10/11, reached through the pywinrt packages (base dependencies on Windows). It
needs the OCR language of each recogniser installed (Settings → Time & language → Language);
English and Chinese (zh-Hans) are both used. It finds text lines, not layout: tables and code are
recognised from the lines' text and positions by the readers. Images stay in memory.
"""

from __future__ import annotations

import asyncio
import importlib
import logging
import re
import threading
from typing import Any

from tujie_agent.ports.ocr import BoxT, OcrLine, OcrWord

log = logging.getLogger(__name__)

_CJK = re.compile(r"[㐀-鿿豈-﫿]")
# The Chinese recogniser puts a space between every pair of Chinese characters.
_CJK_GAP = re.compile(r"(?<=[　-〿㐀-鿿豈-﫿＀-￯]) (?=[　-〿㐀-鿿豈-﫿＀-￯])")
SCALE = 2
"""Images are read at twice their size: Windows OCR misses small text (code symbols, Chinese
strokes) at screen resolution. Boxes are scaled back to the image's own pixels."""
CHINESE_MIN_RATIO = 0.2
"""Below this share of Chinese characters the text is read again with the English recogniser,
which reads English far better (the Chinese one splits words: "oxyg e n")."""


def _winrt(module: str) -> Any:
    return importlib.import_module(f"winrt.windows.{module}")


def windows_ocr_available() -> bool:
    try:
        ocr = _winrt("media.ocr")
    except ImportError:
        return False
    return bool(list(ocr.OcrEngine.available_recognizer_languages))


def _chinese_ratio(text: str) -> float:
    letters = [c for c in text if not c.isspace()]
    return len(_CJK.findall(text)) / len(letters) if letters else 0.0


class WindowsOcrEngine:
    """OCR lines from the Chinese recogniser, or the English one for text with little Chinese."""

    def __init__(self, languages: tuple[str, ...] = ("zh-Hans-CN", "en-US")) -> None:
        self._languages = languages
        self._engines: dict[str, Any] | None = None
        # A Windows OcrEngine runs one RecognizeAsync at a time ("Another RecognizeAsync operation
        # is already running"), and read_lines is called from several worker threads at once.
        # A read takes ~0.25 s, so serialising them costs little.
        self._lock = threading.Lock()

    def _get(self) -> dict[str, Any]:
        if self._engines is None:
            ocr, globalization = _winrt("media.ocr"), _winrt("globalization")
            installed = {lang.language_tag for lang in ocr.OcrEngine.available_recognizer_languages}
            engines = {}
            for tag in self._languages:
                if tag in installed:
                    engines[tag] = ocr.OcrEngine.try_create_from_language(
                        globalization.Language(tag)
                    )
                else:
                    log.warning("Windows OCR language %s is not installed", tag)
            if not engines:
                raise RuntimeError("no Windows OCR language is installed")
            self._engines = engines
        return self._engines

    def read_lines(self, image_png: bytes) -> list[OcrLine]:
        # Called from a worker thread (ingest uses asyncio.to_thread), which has no event loop.
        with self._lock:
            return asyncio.run(self._read(image_png))

    async def _read(self, image_png: bytes) -> list[OcrLine]:
        engines = self._get()
        ocr = _winrt("media.ocr")
        bitmap, scale = await _bitmap(image_png, ocr.OcrEngine.max_image_dimension)
        chinese, english = engines.get("zh-Hans-CN"), engines.get("en-US")
        first = chinese or english or next(iter(engines.values()))
        lines = _lines(await first.recognize_async(bitmap), scale)
        if first is chinese and english is not None:
            text = "".join(line.text for line in lines)
            if _chinese_ratio(text) < CHINESE_MIN_RATIO:
                lines = _lines(await english.recognize_async(bitmap), scale)
        return sorted(lines, key=lambda line: (line.box[1], line.box[0]))


async def _bitmap(image_png: bytes, max_dimension: int) -> tuple[Any, float]:
    """The decoded image, enlarged SCALE times (less if that would pass the OCR size limit)."""
    streams, imaging = _winrt("storage.streams"), _winrt("graphics.imaging")
    stream = streams.InMemoryRandomAccessStream()
    writer = streams.DataWriter(stream)
    writer.write_bytes(image_png)
    await writer.store_async()
    writer.detach_stream()
    stream.seek(0)
    decoder = await imaging.BitmapDecoder.create_async(stream)
    width, height = decoder.pixel_width, decoder.pixel_height
    scale = max(1.0, min(SCALE, max_dimension / max(width, height, 1)))
    transform = imaging.BitmapTransform()
    transform.scaled_width = round(width * scale)
    transform.scaled_height = round(height * scale)
    transform.interpolation_mode = imaging.BitmapInterpolationMode.CUBIC
    bitmap = await decoder.get_software_bitmap_async(
        imaging.BitmapPixelFormat.BGRA8,
        imaging.BitmapAlphaMode.PREMULTIPLIED,
        transform,
        imaging.ExifOrientationMode.IGNORE_EXIF_ORIENTATION,
        imaging.ColorManagementMode.DO_NOT_COLOR_MANAGE,
    )
    return bitmap, transform.scaled_width / width


def _box(rect: Any, scale: float) -> BoxT:
    return (
        round(rect.x / scale),
        round(rect.y / scale),
        round((rect.x + rect.width) / scale),
        round((rect.y + rect.height) / scale),
    )


def _lines(result: Any, scale: float) -> list[OcrLine]:
    lines: list[OcrLine] = []
    for line in result.lines:
        words = tuple(
            OcrWord(str(word.text).strip(), _box(word.bounding_rect, scale))
            for word in line.words
            if str(word.text).strip()
        )
        if not words:
            continue
        box: BoxT = (
            min(w.box[0] for w in words),
            min(w.box[1] for w in words),
            max(w.box[2] for w in words),
            max(w.box[3] for w in words),
        )
        text = _CJK_GAP.sub("", str(line.text)).strip()
        if text:
            lines.append(OcrLine(text, box, words))
    return lines
