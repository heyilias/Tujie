"""Copied text with its crop: the clipboard is the text, OCR of the crop only adds screen boxes,
so the glass can light up quoted lines of a selection the user copied too."""

from __future__ import annotations

import base64

from tujie_agent.adapters.ocr import FakeOcrEngine
from tujie_agent.anchors import build_anchor_registry
from tujie_agent.config import Settings
from tujie_agent.contracts import ExplainRequest, Spec
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.check import SpecChecker
from tujie_agent.pipeline.steps.ingest import IngestStep
from tujie_agent.ports.ocr import OcrLine, OcrWord
from tujie_agent.readers import build_reader_registry
from tujie_agent.visuals import build_visual_registry

TEXT = "Attention lets every token look at every other token.\nIts cost grows with length squared."
CROP = base64.b64encode(b"\x89PNG not really a picture").decode()


def _line(text: str, y: int) -> OcrLine:
    words, x = [], 0
    for word in text.split():
        words.append(OcrWord(text=word, box=(x, y, x + 10 * len(word), y + 20)))
        x += 10 * len(word) + 8
    return OcrLine(text=text, box=(0, y, x, y + 20), words=tuple(words))


# OCR misread the second line ("squarcd"): it is not in the clipboard text, so it gets no box.
LINES = [
    _line("Attention lets every token look at every other token.", 0),
    _line("Its cost grows with length squarcd.", 30),
]


class BrokenOcr:
    def read_lines(self, image_png: bytes) -> list[OcrLine]:
        raise RuntimeError("OCR engine crashed")


async def _ingest(ocr: object, crop: str | None = CROP) -> RequestContext:
    step = IngestStep(build_reader_registry(1500), ocr, None, 1500)  # type: ignore[arg-type]
    request = ExplainRequest(
        screen_rect=[400, 200, 1000, 260], clipboard_text=TEXT, crop_png_base64=crop
    )
    ctx = RequestContext(request_id="clip", request=request)
    await step.run(ctx, EventBus())
    return ctx


async def test_clipboard_text_wins_and_ocr_adds_screen_lines() -> None:
    ocr = FakeOcrEngine(LINES)
    ctx = await _ingest(ocr)
    assert ctx.source is not None
    assert ctx.source.origin == "clipboard" and ctx.source.text == TEXT
    assert ocr.calls == 1
    assert [line.box for line in ctx.ocr_lines] == [
        (x1 + 400, y1 + 200, x2 + 400, y2 + 200) for x1, y1, x2, y2 in (x.box for x in LINES)
    ]


async def test_a_quote_from_copied_text_gets_boxes_on_the_screen() -> None:
    ctx = await _ingest(FakeOcrEngine(LINES))
    assert ctx.source is not None
    spec = Spec.model_validate(
        {
            "version": 1,
            "type": "text_card",
            "language": "en",
            "title": "Attention",
            "summary": "Every token attends to every other, so the cost is quadratic.",
            "elements": [
                {
                    "id": "e1",
                    "label": "Every token looks",
                    "kind": "source",
                    "anchor": {"quote": "every token look at every other token"},
                },
                {
                    "id": "e2",
                    "label": "Quadratic cost",
                    "kind": "source",
                    "anchor": {"quote": "grows with length squared"},
                },
            ],
            "body": {"points": ["e1", "e2"]},
        }
    )
    checker = SpecChecker(build_visual_registry(), build_anchor_registry(90), 0.5)
    result = checker.check(spec, ctx.source, ctx.ocr_lines)
    first, second = result.grounding
    assert first.ok and first.boxes and first.words
    assert first.boxes[0].root[1] == 200  # screen pixels: the crop's origin is added
    assert second.ok and not second.boxes  # grounded in the clipboard, but OCR misread it


async def test_ocr_failing_never_fails_a_copied_selection() -> None:
    ctx = await _ingest(BrokenOcr())
    assert ctx.source is not None and ctx.source.text == TEXT
    assert ctx.ocr_lines == []


async def test_no_crop_means_no_ocr() -> None:
    ocr = FakeOcrEngine(LINES)
    ctx = await _ingest(ocr, crop=None)
    assert ocr.calls == 0 and ctx.ocr_lines == []


def test_the_claude_router_has_time_for_sonnets_first_token(claude_settings: Settings) -> None:
    assert claude_settings.timeouts_s["router"] >= 5
