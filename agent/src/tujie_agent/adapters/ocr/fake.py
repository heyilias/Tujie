"""Scripted OCR for tests: returns the lines and blocks it was given, whatever the image."""

from __future__ import annotations

from tujie_agent.ports.ocr import BoxT, LayoutBlock, OcrLine


class FakeOcrEngine:
    def __init__(self, lines: list[OcrLine]) -> None:
        self._lines = lines
        self.calls = 0

    def read_lines(self, image_png: bytes) -> list[OcrLine]:
        self.calls += 1
        return list(self._lines)


class FakeLayoutDetector:
    def __init__(self, blocks: list[LayoutBlock]) -> None:
        self._blocks = blocks

    def detect(self, image_png: bytes) -> list[LayoutBlock]:
        return list(self._blocks)

    def crop(self, image_png: bytes, box: BoxT) -> bytes:
        return b"crop:" + ",".join(map(str, box)).encode()
