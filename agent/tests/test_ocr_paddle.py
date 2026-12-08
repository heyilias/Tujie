"""Real PaddleOCR on rendered images: a paragraph, a table and a code snippet.

Skipped when the `ocr` extra is not installed (`uv sync --extra ocr`). The first run downloads
the OCR models (network); later runs use the local copies.
"""

from __future__ import annotations

import base64
import importlib.util
import io
from pathlib import Path

import pytest

from tujie_agent.contracts import ExplainRequest, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.ingest import IngestStep
from tujie_agent.readers import build_reader_registry

pytestmark = pytest.mark.skipif(
    importlib.util.find_spec("paddleocr") is None, reason="PaddleOCR is not installed"
)

FONT = Path("C:/Windows/Fonts/arial.ttf")
MONO = Path("C:/Windows/Fonts/consola.ttf")


def _render(lines: list[tuple[int, int, str]], size: tuple[int, int], font_path: Path) -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    if not font_path.is_file():
        pytest.skip(f"font {font_path} is not available")
    image = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(str(font_path), 26)
    for x, y, text in lines:
        draw.text((x, y), text, fill="black", font=font)
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


@pytest.fixture(scope="module")
def ingest() -> IngestStep:
    from tujie_agent.adapters.ocr import PaddleLayoutDetector, PaddleOcrEngine

    return IngestStep(
        build_reader_registry(1500), PaddleOcrEngine("ch"), PaddleLayoutDetector(), 1500
    )


async def _read(step: IngestStep, image: bytes) -> Source:
    request = ExplainRequest(
        screen_rect=[1000, 500, 1900, 800], crop_png_base64=base64.b64encode(image).decode()
    )
    ctx = RequestContext(request_id="ocr", request=request)
    await step.run(ctx, EventBus())
    assert ctx.source is not None
    return ctx.source


async def test_paragraph(ingest: IngestStep) -> None:
    image = _render(
        [
            (20, 20, "Attention weights are computed by taking the dot product"),
            (20, 62, "of the query with each key and applying a softmax function."),
        ],
        (900, 120),
        FONT,
    )
    source = await _read(ingest, image)
    assert source.origin == "ocr"
    assert {r.kind for r in source.regions} == {"text"}
    assert "dot product" in source.text and "softmax" in source.text
    assert all(r.box[0] >= 1000 and r.box[1] >= 500 for r in source.regions)


async def test_table(ingest: IngestStep) -> None:
    rows = [["Model", "Accuracy", "Params"], ["BERT", "91.2", "110M"], ["RoBERTa", "92.8", "125M"]]
    image = _render(
        [
            (30 + c * 230, 20 + r * 50, cell)
            for r, row in enumerate(rows)
            for c, cell in enumerate(row)
        ],
        (700, 180),
        FONT,
    )
    source = await _read(ingest, image)
    tables = [r for r in source.regions if r.kind == "table"]
    assert tables and tables[0].cells is not None
    assert [[c.text for c in row] for row in tables[0].cells] == rows


async def test_code_keeps_its_indentation(ingest: IngestStep) -> None:
    lines = ["def softmax(x):", "    shifted = x - x.max()", "    return e / e.sum()"]
    image = _render([(20, 20 + i * 46, line) for i, line in enumerate(lines)], (700, 170), MONO)
    source = await _read(ingest, image)
    code = [r for r in source.regions if r.kind == "code"]
    assert code and code[0].lines is not None
    assert [line.replace(" ", "") for line in code[0].lines] == [
        line.replace(" ", "") for line in lines
    ]
    assert code[0].lines[1].startswith("    ") and not code[0].lines[0].startswith(" ")
    assert code[0].language == "python"
