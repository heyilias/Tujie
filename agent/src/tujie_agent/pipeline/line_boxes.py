"""Where a grounded anchor is on the screen: its words and their boxes.

The quote checker gives a range in the normalised Source text. Each OCR line is located in that
same text, in reading order, and each of its words inside the line, so the words a range covers
are known exactly:

- `words`: every covered word with its own box, in reading order (narration lights them up one
  at a time);
- `boxes`: one tight box per line, around the covered words (hover highlight).

An engine that gives no word boxes (PaddleOCR) falls back to the line box cut down to the
covered part, assuming even character widths, and no `words`.
"""

from __future__ import annotations

from dataclasses import dataclass

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import GroundingResult, Spec
from tujie_agent.ports.ocr import BoxT, OcrLine, OcrWord


@dataclass(frozen=True)
class PlacedLine:
    start: int
    end: int
    line: OcrLine
    words: tuple[tuple[int, int, OcrWord], ...]
    """(start, end, word) in the normalised Source text, for the words found in the line."""


def _place_words(line: OcrLine, line_start: int) -> tuple[tuple[int, int, OcrWord], ...]:
    text = normalize(line.text)
    placed: list[tuple[int, int, OcrWord]] = []
    cursor = 0
    for word in line.words:
        needle = normalize(word.text)
        at = text.find(needle, cursor) if needle else -1
        if at < 0:
            continue  # OCR's word text and line text disagree; that word gets no box
        placed.append((line_start + at, line_start + at + len(needle), word))
        cursor = at + len(needle)
    return tuple(placed)


def locate_lines(lines: list[OcrLine], text: str) -> list[PlacedLine]:
    """Each OCR line found in the normalised `text`, in order, with its words placed."""
    placed: list[PlacedLine] = []
    cursor = 0
    for line in lines:
        needle = normalize(line.text)
        if not needle:
            continue
        start = text.find(needle, cursor)
        if start < 0:
            start = text.find(needle)  # out of reading order: search the whole text
        if start < 0:
            continue
        end = start + len(needle)
        placed.append(PlacedLine(start, end, line, _place_words(line, start)))
        cursor = end
    return placed


def _union(boxes: list[BoxT]) -> BoxT:
    return (
        min(b[0] for b in boxes),
        min(b[1] for b in boxes),
        max(b[2] for b in boxes),
        max(b[3] for b in boxes),
    )


def spans_for(
    char_range: tuple[int, int], placed: list[PlacedLine]
) -> tuple[list[BoxT], list[OcrWord]]:
    """The covered words, and one box per line around them."""
    first, last = char_range
    boxes: list[BoxT] = []
    words: list[OcrWord] = []
    for item in placed:
        lo, hi = max(first, item.start), min(last, item.end)
        if lo >= hi:
            continue
        covered = [word for start, end, word in item.words if start < hi and end > lo]
        if covered:
            words.extend(covered)
            boxes.append(_union([word.box for word in covered]))
            continue
        x1, y1, x2, y2 = item.line.box
        span = item.end - item.start
        left = x1 + round((x2 - x1) * (lo - item.start) / span)
        right = x1 + round((x2 - x1) * (hi - item.start) / span)
        boxes.append((left, y1, max(right, left + 1), y2))
    return boxes, words


def add_line_boxes(
    grounding: list[GroundingResult], spec: Spec, text: str, lines: list[OcrLine]
) -> list[GroundingResult]:
    """Fills `boxes` and `words` of grounded results that have no boxes yet (quote and lines
    anchors) from the OCR lines. Clipboard text has no lines, so it is returned unchanged."""
    if not lines:
        return grounding
    normalized = normalize(text)
    placed = locate_lines(lines, normalized)
    quotes = {e.id: getattr(e.anchor, "quote", None) for e in spec.elements}
    out: list[GroundingResult] = []
    for result in grounding:
        if not result.ok or result.boxes:
            out.append(result)
            continue
        span: tuple[int, int] | None = None
        if result.char_range:
            span = (result.char_range[0], result.char_range[1])
        elif quote := quotes.get(result.element_id):
            needle = normalize(quote)
            start = normalized.find(needle) if needle else -1
            span = (start, start + len(needle)) if start >= 0 else None
        if span is not None:
            boxes, words = spans_for(span, placed)
            if boxes:  # validated, so boxes and words become the contract's types
                result = GroundingResult.model_validate(
                    {
                        **result.model_dump(),
                        "boxes": [list(box) for box in boxes],
                        "words": [{"text": w.text, "box": list(w.box)} for w in words],
                    }
                )
        out.append(result)
    return out
