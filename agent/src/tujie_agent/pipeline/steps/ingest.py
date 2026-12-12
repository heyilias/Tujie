from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib
import re

from rapidfuzz import fuzz, process

from tujie_agent.contracts import Region, RegionKind, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import OcrEmptyError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.plugins import ContentReader
from tujie_agent.ports.ocr import BoxT, LayoutBlock, LayoutDetector, OcrEngine, OcrLine, RawRegion
from tujie_agent.readers import compose_text, needs_vision, source_id, split_blocks
from tujie_agent.readers.classify import classify, has_code_tokens, looks_like_ocr_equation
from tujie_agent.readers.geometry import (
    code_lines,
    join_paragraph,
    looks_like_table,
    looks_like_table_crop,
    looks_like_table_picture,
    split_captions,
)
from tujie_agent.registry import Registry


def _inside(line: OcrLine, box: BoxT) -> bool:
    cx, cy = (line.box[0] + line.box[2]) / 2, (line.box[1] + line.box[3]) / 2
    return box[0] <= cx <= box[2] and box[1] <= cy <= box[3]


def _reads_as_text(lines: list[OcrLine]) -> bool:
    """A layout "figure" that OCR finds full lines of text in is text. Cropped tight, with no page
    around it, a paragraph or code block is often labelled as an image; a chart's labels are
    short, so it stays a figure."""
    chars = sum(len(line.text.strip()) for line in lines)
    return len(lines) >= 2 and chars >= 60 and chars / len(lines) >= 20


FIGURE_TEXT_COVERAGE = 0.12
"""With no layout model: a crop whose OCR lines cover less than this share of its area, in
short pieces, is a figure (a chart's labels), not a passage of text."""
FIGURE_MAX_LINE_CHARS = 25


def _area(box: BoxT) -> int:
    return max(0, box[2] - box[0]) * max(0, box[3] - box[1])


def looks_like_figure(lines: list[OcrLine], crop: BoxT) -> bool:
    """No text at all, or a little text in short pieces scattered over a large crop (axis
    labels, a legend, tick values). A paragraph, a table or code fills its crop with lines."""
    if not lines:
        return True
    area = _area(crop)
    if area <= 0 or _reads_as_text(lines):
        return False
    covered = sum(_area(line.box) for line in lines) / area
    per_line = sum(len(line.text.strip()) for line in lines) / len(lines)
    return covered < FIGURE_TEXT_COVERAGE and per_line < FIGURE_MAX_LINE_CHARS


EQUATION_NUMBER = re.compile(r"^\(\s*\d{1,3}[a-z]?\s*\)$")
WHERE = re.compile(r"^where\b")
MATH_CHARS = frozenset("=+−—–-×·•/^_∑Σ√∫∂∇‖|αβγδεζηθκλμνξπρστφχψωΓΔΘΛΞΠΦΨΩ")
EQUATION_LINE_CHARS = 45
"""An equation line, as OCR reads it, is short: its pieces lose the spacing and symbols."""
EQUATION_NUMBER_AT = 0.6
"""An equation number sits in the right part of the crop, past this share of its width."""
EQUATION_BAND = 0.2
"""A crop whose text starts this far down has something above it OCR could not read."""


def _equation_number(line: OcrLine, lines: list[OcrLine], crop: BoxT) -> bool:
    """'(3)' at the right edge, alone on its row or beside the equation: a table's '(%)' or
    '(ms)' header sits among other cells."""
    if not EQUATION_NUMBER.match(line.text.strip()):
        return False
    width = crop[2] - crop[0]
    if width <= 0 or line.box[0] - crop[0] < EQUATION_NUMBER_AT * width:
        return False
    row = [x for x in lines if x.box[1] < line.box[3] and line.box[1] < x.box[3]]
    return len(row) <= 2


def looks_like_displayed_equation(lines: list[OcrLine], crop: BoxT) -> bool:
    """A displayed equation as Windows OCR leaves it: an equation number alone on a line
    ('(3)'), or the paper's 'where ...' explanation under short, symbol-laden lines (or under an
    empty band at the top of the crop, where OCR read nothing of the equation). OCR mangles the
    equation itself, so its characters alone are no evidence."""
    texts = [line.text.strip() for line in sorted(lines, key=lambda x: x.box[1])]
    if any(_equation_number(line, lines, crop) for line in lines):
        return True
    where = next((i for i, text in enumerate(texts) if WHERE.match(text)), None)
    if where is None:
        return False
    above = texts[:where]
    if not above:
        height = crop[3] - crop[1]
        top = min(line.box[1] for line in lines) - crop[1]
        return height > 0 and top > EQUATION_BAND * height
    return all(len(text) <= EQUATION_LINE_CHARS for text in above) and any(
        ch in MATH_CHARS for text in above for ch in text
    )


PNG_SIGNATURE = bytes([0x89]) + b"PNG" + bytes([13, 10, 26, 10])


def png_size(image: bytes) -> BoxT | None:
    """(0, 0, width, height) from a PNG's header, or None if it is not a PNG."""
    if len(image) < 24 or not image.startswith(PNG_SIGNATURE):
        return None
    return (0, 0, int.from_bytes(image[16:20], "big"), int.from_bytes(image[20:24], "big"))


def _has_structure(lines: list[OcrLine]) -> bool:
    """Sparse lines that are still a table (maybe captioned) or code (keywords and line endings,
    not indentation: a chart's labels sit at different x positions too)."""
    return looks_like_table(split_captions(lines)[1]) or has_code_tokens(code_lines(lines))


def _classify_lines(lines: list[OcrLine]) -> RegionKind:
    """Kind of a block from its OCR lines, rebuilt into rows. Indentation counts only when the
    rows carry code tokens (keywords, C-style line endings): OCR splits a code line into pieces
    and indentation is a strong sign of code, but an equation's pieces and a post's lines sit
    at different x positions too. An equation OCR has mangled (its '=' or fraction lost) is
    still a formula: `read_formula` then reads it from the crop."""
    rows = code_lines(lines)
    if not has_code_tokens(rows):
        rows = [row.strip() for row in rows]
    joined = "\n".join(rows)
    kind = classify(joined)
    if kind == "text" and looks_like_ocr_equation(joined):
        return "formula"
    return kind


def _bounds(lines: list[OcrLine]) -> BoxT:
    return (
        min(x.box[0] for x in lines),
        min(x.box[1] for x in lines),
        max(x.box[2] for x in lines),
        max(x.box[3] for x in lines),
    )


def _shift(box: BoxT, dx: int, dy: int) -> BoxT:
    return (box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy)


_LATIN_TOKEN = re.compile(r"[A-Za-z0-9]{2,}")
_CJK_CHAR = re.compile(r"[一-鿿]")
CLIPBOARD_MIN_TOKENS = 4
"""Fewer OCR words than this (a picture, a mangled equation): too little to judge the clipboard
by; it is trusted."""
CLIPBOARD_WORD_SCORE = 75
"""An OCR word is found in the clipboard text when a clipboard word is this similar (OCR reads
'1' as 'l', drops a letter, splits 'headi')."""
CLIPBOARD_MIN_SHARE = 0.5
"""Share of each side's words the other must have for the clipboard to be the selection."""


_STOPWORDS = frozenset(
    {"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "which", "its"}
    | {"into", "than", "then", "each", "our", "we", "has", "have", "not", "but", "can", "also"}
)


def _tokens(text: str) -> list[str]:
    """The distinct words that tell texts apart: Latin words and numbers (2+ characters,
    lower-cased, common function words left out) and single CJK characters."""
    latin = [t.lower() for t in _LATIN_TOKEN.findall(text)]
    words = [t for t in latin if t not in _STOPWORDS and len(t) >= 2]
    return list(dict.fromkeys(words + _CJK_CHAR.findall(text)))


def _found_share(words: list[str], other: list[str]) -> float:
    pool = sorted(set(other))
    if not words:
        return 1.0
    found = sum(
        1
        for word in words
        if word in pool
        or (
            len(word) >= 3
            and process.extractOne(word, pool, scorer=fuzz.ratio, score_cutoff=CLIPBOARD_WORD_SCORE)
            is not None
        )
    )
    return found / len(words)


def clipboard_matches(clipboard: str, ocr_text: str) -> bool:
    """Whether the clipboard holds the selection's text. The app copies the front app's text
    selection (Ctrl+C); in a PDF viewer that is often a stale selection from earlier, somewhere
    else on the page. It is the selection when most of the OCR's words are in it and most of its
    words are in the OCR: forgiving, as OCR misreads words and mangles maths. With too little OCR
    text to judge by, the clipboard is trusted."""
    ocr_words = _tokens(ocr_text)
    if len(set(ocr_words)) < CLIPBOARD_MIN_TOKENS:
        return True
    clip_words = _tokens(clipboard)
    if not clip_words:
        return False
    return (
        _found_share(ocr_words, clip_words) >= CLIPBOARD_MIN_SHARE
        and _found_share(clip_words, ocr_words) >= CLIPBOARD_MIN_SHARE
    )


class IngestStep:
    """Builds the Source.

    - Clipboard text, when there is some: split into blocks, each tagged text / table / code /
      formula, and read by the reader for its kind. Exact text beats OCR; the crop, when it
      comes too, is still OCR'd, only for the screen boxes of its lines (`ctx.ocr_lines`).
    - Otherwise the crop: local OCR for the lines, layout detection for the regions, each region
      read by the reader for its kind. Formula crops are kept (in memory) for `read_formula`.
      Figures are kept with the labels found in them; a figure may have no text at all (the
      filler then explains it from the picture, if its model can see).
    """

    name = "ingest"

    def __init__(
        self,
        readers: Registry[RegionKind, ContentReader],
        ocr: OcrEngine | None,
        layout: LayoutDetector | None,
        max_chars: int,
        tables_as_figures: bool = False,
    ) -> None:
        self._readers = readers
        self._ocr = ocr
        self._layout = layout
        self._max_chars = max_chars
        self._tables_as_figures = tables_as_figures

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        if ctx.source is not None:
            return  # a follow-up reuses the Source of the explanation it follows
        request = ctx.request
        rect: BoxT = (
            request.screen_rect[0],
            request.screen_rect[1],
            request.screen_rect[2],
            request.screen_rect[3],
        )
        clipboard = (request.clipboard_text or "").strip()
        lines: list[OcrLine] | None = None
        tables: set[int] = set()  # indices of the regions that are tables toured as figures
        if clipboard and request.crop_png_base64 and self._ocr is not None:
            # The clipboard is trusted only if it is the selection: checked against the crop's
            # OCR. A table is toured on its picture, so its OCR is used even then.
            lines = await asyncio.to_thread(self._lines_for_boxes, request.crop_png_base64, rect)
            if lines and self._tables_as_figures and looks_like_table_crop(lines):
                ctx.notes.append("clipboard text ignored: the selection is a table")
                clipboard = ""
            elif lines and not clipboard_matches(clipboard, " ".join(x.text for x in lines)):
                ctx.notes.append("clipboard text ignored: it is not what the selection shows")
                clipboard = ""
        if clipboard:
            clipboard = clipboard[: self._max_chars]
            raws = [
                RawRegion(kind=kind, box=rect, text=text) for kind, text in split_blocks(clipboard)
            ]
            origin = "clipboard"
            if request.crop_png_base64 and self._ocr is not None:
                # The clipboard is the better text; OCR of the crop (~0.25 s) only gives its
                # lines screen boxes, so the glass can light up what an anchor quotes.
                ctx.ocr_lines = lines or []
        elif request.crop_png_base64:
            raws, tables = await asyncio.to_thread(
                self._from_image, self._decode(request.crop_png_base64), rect, lines
            )
            origin = "ocr"
            ctx.ocr_lines = [line for raw in raws for line in raw.lines]
        else:
            raise OcrEmptyError("no clipboard text and no image")

        regions: list[Region] = []
        for index, raw in enumerate(raws, start=1):
            region = await self._readers.get(raw.kind).read(raw, f"r{index}")
            regions.append(region)
            if origin == "ocr" and index - 1 in tables:
                ctx.table_figures.add(region.id)
            if raw.image_png is not None and needs_vision(region):
                ctx.crops[region.id] = raw.image_png

        text = clipboard if origin == "clipboard" else compose_text(regions, self._max_chars)
        has_figure = any(region.kind == "figure" for region in regions)
        if not text.strip() and not ctx.crops and not has_figure:
            raise OcrEmptyError("no text found in the selection")

        ctx.source = Source(
            source_id=source_id(text, regions, request.crop_png_base64),
            origin=origin,
            text=text,
            regions=regions,
            screen_rect=list(rect),
            document_id=hashlib.sha256((request.document_hint or "").encode()).hexdigest()[:16],
            question=request.question,
        )
        kinds = ", ".join(f"{r.id}:{r.kind}" for r in regions)
        ctx.notes.append(f"{origin}; regions {kinds}")

    def _table_picture(self, lines: list[OcrLine]) -> bool:
        """With `tables_as_figures`: a table in a screenshot (captions aside), holes and all, or
        a picture whose labels line up like one (a diagram's blocks): toured as a figure."""
        return self._tables_as_figures and (
            looks_like_table_picture(split_captions(lines)[1]) or looks_like_table_crop(lines)
        )

    def _surely_table(self, lines: list[OcrLine]) -> bool:
        """With `tables_as_figures`: surely a table (a "Table N:" caption, or rows of numbers),
        so its tour is a table's (`figure_kind: "table"`), whatever the filler would pick."""
        return self._tables_as_figures and looks_like_table_crop(lines)

    @staticmethod
    def _decode(data: str) -> bytes:
        try:
            return base64.b64decode(data, validate=True)
        except (binascii.Error, ValueError) as error:
            raise OcrEmptyError("the selection image could not be read") from error

    def _lines_for_boxes(self, data: str, rect: BoxT) -> list[OcrLine]:
        """OCR lines of the crop in screen pixels, for boxes only: a line the OCR misread is
        not found in the clipboard text and gets no box. Never fails the request."""
        assert self._ocr is not None
        try:
            lines = self._ocr.read_lines(base64.b64decode(data, validate=True))
        except Exception:  # boxes are a nicety; the clipboard text is enough
            return []
        return [line.shifted(rect[0], rect[1]) for line in lines]

    def _from_image(
        self, image: bytes, rect: BoxT, read: list[OcrLine] | None = None
    ) -> tuple[list[RawRegion], set[int]]:
        """Runs in a worker thread: OCR and layout detection are CPU-bound. `read`: the crop's
        OCR lines (screen pixels), when they were read already. Returns the raw regions and the
        indices of those that are tables toured as figures."""
        if self._ocr is None:
            raise OcrEmptyError("no clipboard text, and local OCR is not installed")
        dx, dy = rect[0], rect[1]
        if read is None:
            lines = [line.shifted(dx, dy) for line in self._ocr.read_lines(image)]
        else:
            lines = read
        full: BoxT = (0, 0, rect[2] - rect[0], rect[3] - rect[1])

        blocks: list[LayoutBlock] = self._layout.detect(image) if self._layout else []
        if not blocks:
            # No layout model: one region, its kind guessed from the text (code, table, ...);
            # a crop with only a few short labels on it is a figure.
            crop = png_size(image) or full
            if self._table_picture(lines):
                kind: RegionKind = "figure"  # toured on the table, read from the picture
            elif looks_like_figure(lines, crop) and not _has_structure(lines):
                kind = "figure"
            elif looks_like_displayed_equation([x.shifted(-dx, -dy) for x in lines], crop):
                kind = "formula"  # the whole crop: the equation and its "where" lines
            else:
                kind = _classify_lines(lines)
            blocks = [LayoutBlock(kind=kind, box=full)]
        blocks.sort(key=lambda b: (b.box[1], b.box[0]))

        raws: list[RawRegion] = []
        tables: list[RawRegion] = []
        used: set[int] = set()
        for block in blocks:
            screen_box = _shift(block.box, dx, dy)
            mine = [
                i for i, line in enumerate(lines) if i not in used and _inside(line, screen_box)
            ]
            used.update(mine)
            image_png = None
            if block.kind == "formula":
                # The formula's own crop; with no layout model the whole selection is the formula.
                image_png = self._layout.crop(image, block.box) if self._layout else image
            block_lines = [lines[i] for i in mine]
            kind = block.kind
            if kind == "figure" and _reads_as_text(block_lines):
                kind = _classify_lines(block_lines)
            surely_table = kind == "table" and self._tables_as_figures
            surely_table = surely_table or self._surely_table(block_lines)
            if kind in ("table", "text") and (surely_table or self._table_picture(block_lines)):
                kind = "figure"
            if kind == "text":
                above, grid, below = split_captions(block_lines)
                if looks_like_table(grid):  # a table drawn without borders, maybe captioned
                    parts: tuple[tuple[RegionKind, list[OcrLine]], ...] = (
                        ("text", above),
                        ("table", grid),
                        ("text", below),
                    )
                    raws += [
                        RawRegion(kind=part_kind, box=_bounds(part), lines=part)
                        for part_kind, part in parts
                        if part
                    ]
                    continue
            raw = RawRegion(kind=kind, box=screen_box, lines=block_lines, image_png=image_png)
            raws.append(raw)
            if kind == "figure" and surely_table:
                tables.append(raw)
        leftover = [line for i, line in enumerate(lines) if i not in used]
        if leftover and join_paragraph(leftover).strip():
            raws.append(RawRegion(kind="text", box=rect, lines=leftover))
        # Regions with no text that are not formulas or figures carry nothing to explain.
        kept = [
            raw for raw in raws if raw.lines or raw.kind == "figure" or raw.image_png is not None
        ]
        return kept, {i for i, raw in enumerate(kept) if any(raw is t for t in tables)}
