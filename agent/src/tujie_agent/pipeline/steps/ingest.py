from __future__ import annotations

import asyncio
import base64
import binascii
import hashlib

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import Region, RegionKind, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import OcrEmptyError, UnsupportedContentError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.plugins import ContentReader
from tujie_agent.ports.ocr import BoxT, LayoutBlock, LayoutDetector, OcrEngine, OcrLine, RawRegion
from tujie_agent.readers import compose_text, needs_vision, split_blocks
from tujie_agent.readers.classify import classify
from tujie_agent.readers.geometry import code_lines, join_paragraph, looks_like_table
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


def _classify_lines(lines: list[OcrLine]) -> RegionKind:
    """Kind of a block from its OCR lines, rebuilt into rows with their indentation first: OCR
    splits a code line into pieces, and indentation is a strong sign of code."""
    return classify("\n".join(code_lines(lines)))


def _shift(box: BoxT, dx: int, dy: int) -> BoxT:
    return (box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy)


class IngestStep:
    """Builds the Source.

    - Clipboard text, when there is some: split into blocks, each tagged text / table / code /
      formula, and read by the reader for its kind. Exact text beats OCR.
    - Otherwise the crop: local OCR for the lines, layout detection for the regions, each region
      read by the reader for its kind. Formula crops are kept (in memory) for `read_formula`.
    """

    name = "ingest"

    def __init__(
        self,
        readers: Registry[RegionKind, ContentReader],
        ocr: OcrEngine | None,
        layout: LayoutDetector | None,
        max_chars: int,
    ) -> None:
        self._readers = readers
        self._ocr = ocr
        self._layout = layout
        self._max_chars = max_chars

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
        if clipboard:
            clipboard = clipboard[: self._max_chars]
            raws = [
                RawRegion(kind=kind, box=rect, text=text) for kind, text in split_blocks(clipboard)
            ]
            origin = "clipboard"
        elif request.crop_png_base64:
            raws = await asyncio.to_thread(
                self._from_image, self._decode(request.crop_png_base64), rect
            )
            origin = "ocr"
            ctx.ocr_lines = [line for raw in raws for line in raw.lines]
        else:
            raise OcrEmptyError("no clipboard text and no image")

        regions: list[Region] = []
        for index, raw in enumerate(raws, start=1):
            region = await self._readers.get(raw.kind).read(raw, f"r{index}")
            regions.append(region)
            if raw.image_png is not None and needs_vision(region):
                ctx.crops[region.id] = raw.image_png

        if regions and all(region.kind == "figure" for region in regions):
            raise UnsupportedContentError("the selection is only a figure")
        text = clipboard if origin == "clipboard" else compose_text(regions, self._max_chars)
        if not text.strip() and not ctx.crops:
            raise OcrEmptyError("no text found in the selection")

        ctx.source = Source(
            source_id=hashlib.sha256(normalize(text).encode()).hexdigest(),
            origin=origin,
            text=text,
            regions=regions,
            screen_rect=list(rect),
            document_id=hashlib.sha256((request.document_hint or "").encode()).hexdigest()[:16],
            question=request.question,
        )
        kinds = ", ".join(f"{r.id}:{r.kind}" for r in regions)
        ctx.notes.append(f"{origin}; regions {kinds}")

    @staticmethod
    def _decode(data: str) -> bytes:
        try:
            return base64.b64decode(data, validate=True)
        except (binascii.Error, ValueError) as error:
            raise OcrEmptyError("the selection image could not be read") from error

    def _from_image(self, image: bytes, rect: BoxT) -> list[RawRegion]:
        """Runs in a worker thread: OCR and layout detection are CPU-bound."""
        if self._ocr is None:
            raise OcrEmptyError("no clipboard text, and local OCR is not installed")
        dx, dy = rect[0], rect[1]
        lines = [line.shifted(dx, dy) for line in self._ocr.read_lines(image)]
        full: BoxT = (0, 0, rect[2] - rect[0], rect[3] - rect[1])

        blocks: list[LayoutBlock] = self._layout.detect(image) if self._layout else []
        if not blocks:
            # No layout model: one region, its kind guessed from the text (code, table, ...).
            kind = _classify_lines(lines) if lines else "text"
            blocks = [LayoutBlock(kind=kind, box=full)]
        blocks.sort(key=lambda b: (b.box[1], b.box[0]))

        raws: list[RawRegion] = []
        used: set[int] = set()
        for block in blocks:
            screen_box = _shift(block.box, dx, dy)
            mine = [
                i for i, line in enumerate(lines) if i not in used and _inside(line, screen_box)
            ]
            used.update(mine)
            image_png = None
            if block.kind == "formula" and self._layout is not None:
                image_png = self._layout.crop(image, block.box)
            block_lines = [lines[i] for i in mine]
            kind = block.kind
            if kind == "figure" and _reads_as_text(block_lines):
                kind = _classify_lines(block_lines)
            if kind == "text" and looks_like_table(block_lines):
                kind = "table"  # a table drawn without borders
            raws.append(
                RawRegion(
                    kind=kind,
                    box=screen_box,
                    lines=block_lines,
                    image_png=image_png,
                )
            )
        leftover = [line for i, line in enumerate(lines) if i not in used]
        if leftover and join_paragraph(leftover).strip():
            raws.append(RawRegion(kind="text", box=rect, lines=leftover))
        # Regions with no text that are not formulas or figures carry nothing to explain.
        return [
            raw for raw in raws if raw.lines or raw.kind == "figure" or raw.image_png is not None
        ]
