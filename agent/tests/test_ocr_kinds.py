"""Region kinds the eval got wrong: a captioned table read as text, a chart and an equation read
as code. Rendered paper crops through Windows OCR (skipped without it), then the rules alone."""

from __future__ import annotations

import base64
from pathlib import Path

import pytest

from tujie_agent.adapters.ocr.windows import windows_ocr_available
from tujie_agent.contracts import ExplainRequest, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.ingest import IngestStep, _classify_lines
from tujie_agent.ports.ocr import OcrLine
from tujie_agent.readers import build_reader_registry
from tujie_agent.readers.classify import classify, has_code_tokens, looks_like_ocr_equation
from tujie_agent.readers.geometry import looks_like_table, split_captions

DATA = Path(__file__).parent / "data"
real_ocr = pytest.mark.skipif(not windows_ocr_available(), reason="Windows OCR is not available")


async def _read(name: str) -> tuple[Source, RequestContext]:
    from tujie_agent.adapters.ocr import WindowsOcrEngine

    step = IngestStep(build_reader_registry(1500), WindowsOcrEngine(), None, 1500)
    image = (DATA / name).read_bytes()
    request = ExplainRequest(
        screen_rect=[100, 100, 740, 520], crop_png_base64=base64.b64encode(image).decode()
    )
    ctx = RequestContext(request_id="kinds", request=request)
    await step.run(ctx, EventBus())
    assert ctx.source is not None
    return ctx.source, ctx


@real_ocr
async def test_captioned_table_is_a_caption_and_a_table() -> None:
    source, _ = await _read("ocr_table_caption.png")
    assert [r.kind for r in source.regions] == ["text", "table"]
    caption, table = source.regions
    assert caption.text is not None and caption.text.startswith("Table 2")
    assert table.cells is not None
    assert [c.text for c in table.cells[0]] == ["Model", "BLEU", "Params", "Training cost"]
    assert caption.box[3] <= table.box[1]  # each region has its own box, caption on top


@real_ocr
async def test_chart_is_a_figure_with_its_labels() -> None:
    source, _ = await _read("ocr_chart.png")
    assert [r.kind for r in source.regions] == ["figure"]
    assert "Validation loss" in source.text


@real_ocr
async def test_equation_is_a_formula_sent_to_the_vision_reader() -> None:
    source, ctx = await _read("ocr_equation.png")
    assert [r.kind for r in source.regions] == ["formula"]
    assert source.regions[0].id in ctx.crops  # read_formula reads the crop, not the OCR


def _row(y: int, *cells: tuple[int, str]) -> list[OcrLine]:
    return [OcrLine(text=t, box=(x, y, x + 8 * len(t), y + 16)) for x, t in cells]


GRID = [
    *_row(60, (20, "Model"), (230, "BLEU"), (330, "Params")),
    *_row(95, (20, "ByteNet"), (230, "23.8"), (330, "-")),
    *_row(130, (20, "ConvS2S"), (230, "25.2"), (330, "216M")),
]
CAPTION = _row(10, (10, "Table 2: BLEU scores on the WMT 2014 test set."))
NOTE = _row(170, (10, "Results are averaged over five runs of each model."))


def test_split_captions_finds_a_caption_above_and_a_note_below() -> None:
    above, grid, below = split_captions(CAPTION + GRID + NOTE)
    assert above == CAPTION and below == NOTE and grid == GRID
    assert not looks_like_table(CAPTION + GRID)  # why the split is needed
    assert looks_like_table(grid)


def test_split_captions_leaves_a_plain_table_alone() -> None:
    assert split_captions(GRID) == ([], GRID, [])


def test_code_tokens() -> None:
    assert has_code_tokens(["def f(x):", "    return x"])
    assert has_code_tokens(["int x = 1;"])
    assert not has_code_tokens(["Attention(Q, K, V)", "    softmax ) V"])
    assert not has_code_tokens(["Validation loss", "  4.0", "Transformer"])


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Attention(Q, K, V) softmax ) V", True),
        ("y = W x + b", True),
        ("f(x) = sum_i w_i x_i", True),
        ("The model reads the whole sentence (all at once).", False),
        ("for i in range(n): x[i] = 0;", False),
    ],
)
def test_looks_like_ocr_equation(text: str, expected: bool) -> None:
    assert looks_like_ocr_equation(text) is expected


def test_an_indented_equation_is_not_code() -> None:
    assert classify("    y = W x + b\n  z = y ^ 2") == "formula"
    lines = [
        OcrLine(text="Attention(Q, K, V)", box=(10, 40, 220, 64)),
        OcrLine(text="softmax", box=(260, 40, 350, 64)),
        OcrLine(text=") V", box=(445, 40, 480, 64)),
        OcrLine(text="T", box=(408, 8, 416, 22)),
    ]
    assert _classify_lines(lines) == "formula"


def test_indented_code_with_keywords_stays_code() -> None:
    lines = [
        OcrLine(text="def search(items):", box=(10, 10, 190, 26)),
        OcrLine(text="lo, hi = 0, len(items)", box=(50, 40, 270, 56)),
        OcrLine(text="return lo", box=(50, 70, 140, 86)),
    ]
    assert _classify_lines(lines) == "code"
