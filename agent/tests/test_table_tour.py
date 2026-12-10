"""A screenshot of a table is toured on the table itself (`features.table_tour`): ingest makes it
a figure region, so the filler reads the cells from the picture. OCR mangles a table's maths and
drops cells; the lines below are what Windows OCR read from the Transformer paper's Table 1."""

from __future__ import annotations

import base64

from tujie_agent.adapters.ocr.fake import FakeOcrEngine
from tujie_agent.contracts import ExplainRequest
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.ingest import IngestStep
from tujie_agent.ports.ocr import OcrLine
from tujie_agent.readers import build_reader_registry
from tujie_agent.readers.geometry import looks_like_table, looks_like_table_picture

# Windows OCR of the complexity table: 7 of its 12 maths cells lost, two mangled.
COMPLEXITY_TABLE = [
    OcrLine("Layer Type", (39, 12, 114, 27)),
    OcrLine("Complexity per Layer", (230, 12, 378, 27)),
    OcrLine("Sequential", (399, 12, 468, 27)),
    OcrLine("Maximum Path Length", (490, 12, 644, 27)),
    OcrLine("Operations", (398, 30, 470, 45)),
    OcrLine("Self-Attention", (39, 50, 134, 62)),
    OcrLine("0(1)", (416, 50, 450, 66)),
    OcrLine("0(1)", (550, 50, 583, 66)),
    OcrLine("()(n • (12)", (272, 67, 335, 85)),
    OcrLine("Recurrent", (39, 70, 104, 82)),
    OcrLine("•n • (12)", (294, 86, 346, 104)),
    OcrLine("Convolutional", (38, 88, 132, 100)),
    OcrLine("0(1)", (416, 88, 450, 104)),
    OcrLine("0(1)", (416, 106, 450, 123)),
    OcrLine("O(n/r)", (542, 106, 592, 123)),
    OcrLine("Self-Attention (restricted)", (39, 107, 210, 122)),
]

PARAGRAPH = [
    OcrLine("Batch normalization rescales each feature using the mean and", (10, 10, 600, 28)),
    OcrLine("variance of the current mini-batch, then a learned scale and", (10, 32, 600, 50)),
    OcrLine("shift let the layer recover the distribution it needs.", (10, 54, 540, 72)),
]


def test_a_table_with_holes_is_still_a_table_picture() -> None:
    assert not looks_like_table(COMPLEXITY_TABLE)  # the holes fail the strict check
    assert looks_like_table_picture(COMPLEXITY_TABLE)
    assert not looks_like_table_picture(PARAGRAPH)


async def _regions(tour: bool, lines: list[OcrLine]) -> list[str]:
    step = IngestStep(
        build_reader_registry(1500), FakeOcrEngine(lines), None, 1500, tables_as_figures=tour
    )
    request = ExplainRequest(
        screen_rect=[0, 0, 680, 130], crop_png_base64=base64.b64encode(b"png").decode()
    )
    ctx = RequestContext(request_id="table", request=request)
    await step.run(ctx, EventBus())
    assert ctx.source is not None
    return [r.kind for r in ctx.source.regions]


async def test_a_table_screenshot_becomes_a_figure_to_tour() -> None:
    assert await _regions(True, COMPLEXITY_TABLE) == ["figure"]
    assert await _regions(True, PARAGRAPH) == ["text"]
    # Off: the table reads as text, as before.
    assert await _regions(False, COMPLEXITY_TABLE) != ["figure"]
