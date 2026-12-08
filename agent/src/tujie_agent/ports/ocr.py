from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol

from tujie_agent.contracts import RegionKind

BoxT = tuple[int, int, int, int]


@dataclass(frozen=True)
class OcrWord:
    """One recognised word (one character for Chinese), in the same pixels as its line."""

    text: str
    box: BoxT


@dataclass(frozen=True)
class OcrLine:
    """One line of recognised text. `box` is in the pixels of the image that was read.

    `words` are its words with their own boxes, in reading order, when the engine gives them
    (Windows OCR does, PaddleOCR does not); they let narration light up one word at a time.
    """

    text: str
    box: BoxT
    words: tuple[OcrWord, ...] = ()

    def shifted(self, dx: int, dy: int) -> OcrLine:
        """The same line with every box moved by (dx, dy): image pixels → screen pixels."""

        def move(box: BoxT) -> BoxT:
            return (box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy)

        words = tuple(OcrWord(w.text, move(w.box)) for w in self.words)
        return OcrLine(self.text, move(self.box), words)


@dataclass(frozen=True)
class RawRegion:
    """A region before a ContentReader reads it: found by layout detection on the crop, or split
    from clipboard text. Boxes are in screen pixels.

    - `text`: exact text (clipboard); readers prefer it to OCR.
    - `lines`: OCR lines inside the region, boxes in screen pixels.
    - `image_png`: the region's crop, kept in memory only (formula reading needs it).
    """

    kind: RegionKind
    box: BoxT
    text: str | None = None
    lines: list[OcrLine] = field(default_factory=list)
    image_png: bytes | None = None


@dataclass(frozen=True)
class LayoutBlock:
    """What a layout detector returns: a box (pixels of the analysed image) and its kind."""

    kind: RegionKind
    box: BoxT
    score: float = 1.0


class OcrEngine(Protocol):
    def read_lines(self, image_png: bytes) -> list[OcrLine]:
        """All text lines of the image, in reading order, boxes in image pixels."""
        ...


class LayoutDetector(Protocol):
    def detect(self, image_png: bytes) -> list[LayoutBlock]:
        """Blocks of the image tagged text / formula / table / code / figure."""
        ...

    def crop(self, image_png: bytes, box: BoxT) -> bytes:
        """The PNG of one block (image pixels), for the vision model. Stays in memory."""
        ...
