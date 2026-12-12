"""The same selection gets the same kind of drawing every time: a table is toured as a table, prose
gets a drawing that moves (never a comparison grid), and a stale clipboard (the PDF viewer copies
an old text selection) is not taken for the selection."""

from __future__ import annotations

import base64

from tujie_agent.adapters.ocr.fake import FakeOcrEngine
from tujie_agent.contracts import ExplainRequest
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.ingest import IngestStep, clipboard_matches
from tujie_agent.pipeline.steps.route import TEXT_CHOICES
from tujie_agent.ports.ocr import OcrLine
from tujie_agent.readers import build_reader_registry
from tujie_agent.readers.classify import looks_like_ocr_equation
from tujie_agent.readers.geometry import looks_like_table_crop

# Windows OCR of Table 4 of the Transformer paper (abridged): one wide row merges two columns,
# the caption is read as two lines, so the strict grid checks miss it.
PARSER_TABLE = [
    OcrLine("Table 4: The Transformer generalizes well to English constituency", (7, 20, 642, 35)),
    OcrLine("of WSJ)", (8, 38, 60, 52)),
    OcrLine("Parser", (166, 57, 212, 68)),
    OcrLine("Training", (370, 57, 429, 72)),
    OcrLine("WSJ 23 Fl", (499, 57, 572, 70)),
    OcrLine("Vinyals & Kaiser el al. (2014) [37] WSJ only, discriminative", (77, 75, 479, 90)),
    OcrLine("88.3", (522, 75, 549, 86)),
    OcrLine("Petrov et al. (2006) [291", (112, 93, 265, 107)),
    OcrLine("WSJ only, discriminative", (320, 93, 479, 108)),
    OcrLine("90.4", (522, 93, 550, 104)),
    OcrLine("Zhu et al. (2013) [401", (119, 110, 257, 124)),
    OcrLine("WSJ only, discriminative", (320, 110, 479, 125)),
    OcrLine("90.4", (522, 110, 550, 122)),
    OcrLine("Transformer (4 la ers)", (116, 145, 260, 158)),
    OcrLine("WSJ onl , discriminative", (320, 145, 479, 158)),
    OcrLine("91.3", (522, 145, 549, 156)),
    OcrLine("Huang & Harper (2009) [141", (96, 180, 280, 195)),
    OcrLine("semi-supervised", (348, 180, 452, 195)),
    OcrLine("91.3", (522, 180, 549, 192)),
]

# The table's rows without its caption: rows of several pieces, numbers in them.
UNCAPTIONED = PARSER_TABLE[2:]

# A diagram whose block labels line up like a table (Figure 2's attention blocks).
DIAGRAM = [
    OcrLine("Scaled Dot-Product Attention", (20, 5, 220, 20)),
    OcrLine("Multi-Head Attention", (300, 5, 450, 20)),
    OcrLine("MatMul", (90, 30, 140, 42)),
    OcrLine("Linear", (360, 30, 400, 42)),
    OcrLine("SoftMax", (90, 60, 145, 72)),
    OcrLine("Concat", (360, 60, 405, 72)),
    OcrLine("Mask (opt.)", (85, 90, 150, 102)),
    OcrLine("Scaled Dot-Product", (330, 90, 440, 102)),
    OcrLine("Scale", (95, 120, 135, 132)),
    OcrLine("Linear", (330, 150, 370, 162)),
    OcrLine("Linear", (400, 150, 440, 162)),
]

ENCODER = [
    OcrLine(
        "Encoder: The encoder is composed of a stack of N = 6 identical layers.", (5, 5, 600, 20)
    ),
    OcrLine(
        "Each layer has two sub-layers. The first is a multi-head self-attention", (5, 24, 600, 39)
    ),
    OcrLine(
        "mechanism, and the second is a simple, position-wise fully connected", (5, 43, 600, 58)
    ),
    OcrLine(
        "feed-forward network. We employ a residual connection around each of", (5, 62, 600, 77)
    ),
]
ENCODER_TEXT = " ".join(line.text for line in ENCODER)
STALE = (
    "Residual Dropout We apply dropout to the output of each sub-layer, before it is added to "
    "the sub-layer input and normalized. Label Smoothing During training, we employed label "
    "smoothing of value 0.1."
)


def test_a_table_is_surely_a_table_a_diagram_is_not() -> None:
    assert looks_like_table_crop(PARSER_TABLE)
    assert looks_like_table_crop(UNCAPTIONED)
    assert not looks_like_table_crop(DIAGRAM)
    assert not looks_like_table_crop(ENCODER)


async def _ingest(lines: list[OcrLine], clipboard: str | None = None) -> RequestContext:
    step = IngestStep(
        build_reader_registry(1500), FakeOcrEngine(lines), None, 1500, tables_as_figures=True
    )
    request = ExplainRequest(
        screen_rect=[0, 0, 660, 300],
        crop_png_base64=base64.b64encode(b"png").decode(),
        clipboard_text=clipboard,
    )
    ctx = RequestContext(request_id="t", request=request)
    await step.run(ctx, EventBus())
    return ctx


async def test_a_table_screenshot_is_a_table_tour() -> None:
    for lines in (PARSER_TABLE, UNCAPTIONED):
        ctx = await _ingest(lines)
        assert ctx.source is not None
        assert [r.kind for r in ctx.source.regions] == ["figure"]
        assert ctx.table_figures == {"r1"}
    ctx = await _ingest(DIAGRAM)
    assert ctx.source is not None and ctx.table_figures == set()


async def test_a_table_is_toured_on_its_picture_even_with_clipboard_text() -> None:
    text = "\n".join(line.text for line in PARSER_TABLE)
    ctx = await _ingest(PARSER_TABLE, clipboard=text)
    assert ctx.source is not None and ctx.source.origin == "ocr"
    assert ctx.table_figures == {"r1"}


def test_clipboard_matching() -> None:
    assert clipboard_matches(ENCODER_TEXT, ENCODER_TEXT)
    # OCR misreads a few words: still the selection.
    assert clipboard_matches(ENCODER_TEXT, ENCODER_TEXT.replace("identical", "identlcal"))
    assert not clipboard_matches(STALE, ENCODER_TEXT)
    # The selection plus much more other text is not the selection (a little more is let pass).
    other = (
        "We used the Adam optimizer with beta values of 0.9 and 0.98, varying the learning rate "
        "over the course of training, increasing it linearly for the first warmup steps, and "
        "decreasing it thereafter proportionally to the inverse square root of the step number. "
        "Training took twelve hours on eight NVIDIA P100 GPUs for the base models, "
        "whose steps took about "
        "0.4 seconds; big models trained for 300,000 steps, or three and a half days."
    )
    assert not clipboard_matches(ENCODER_TEXT + " " + other, ENCODER_TEXT)
    # Too little OCR text to judge by: trusted.
    assert clipboard_matches("Attention(Q, K, V) = softmax(QK^T / sqrt(d_k)) V", "QICT dk")


async def test_a_stale_clipboard_is_ignored() -> None:
    ctx = await _ingest(ENCODER, clipboard=STALE)
    assert ctx.source is not None and ctx.source.origin == "ocr"
    assert "Residual" not in ctx.source.text and "encoder" in ctx.source.text
    assert any("clipboard text ignored" in note for note in ctx.notes)


async def test_a_matching_clipboard_is_used() -> None:
    ctx = await _ingest(ENCODER, clipboard=ENCODER_TEXT)
    assert ctx.source is not None and ctx.source.origin == "clipboard"
    assert ctx.ocr_lines  # still read, for the boxes


def test_prose_choices_are_drawings_that_move() -> None:
    assert "comparison" not in TEXT_CHOICES and "table" not in TEXT_CHOICES
    assert "text_card" not in TEXT_CHOICES  # the fallback only


def test_equations_ocr_mangled() -> None:
    assert looks_like_ocr_equation(
        "MultiHead(Q, K, V) Concat(headl, ..., headh)VVO\nwhere headi Attention(QWiQ , ICWiK, vvvY)"
    )
    assert not looks_like_ocr_equation(ENCODER_TEXT)


def test_a_table_tour_is_a_table_tour_whatever_the_filler_wrote() -> None:
    import json
    from pathlib import Path

    from tujie_agent.contracts import Spec
    from tujie_agent.pipeline.context import Route
    from tujie_agent.pipeline.steps.check import table_kind

    data = json.loads(
        (Path(__file__).parents[2] / "contracts/fixtures/specs/figure_loss_curve.json").read_text(
            encoding="utf-8"
        )
    )
    spec = Spec.model_validate(data)
    request = ExplainRequest(screen_rect=[0, 0, 10, 10], clipboard_text="x")
    ctx = RequestContext(request_id="k", request=request)
    ctx.route = Route(visual_type="figure", language="en", main_region="r1")
    assert table_kind(spec, ctx).body.get("figure_kind") == spec.body.get("figure_kind")
    ctx.table_figures = {"r1"}
    assert table_kind(spec, ctx).body["figure_kind"] == "table"


def test_a_header_read_as_one_line_is_split_at_its_wide_gaps() -> None:
    from tujie_agent.pipeline.table_grid import _pieces
    from tujie_agent.ports.ocr import OcrWord

    words = [
        ("Complexity", 218, 290),
        ("per", 294, 316),
        ("Layer", 320, 360),
        ("Sequential", 399, 468),
        ("Maximum", 490, 548),
        ("Path", 552, 580),
        ("Length", 584, 615),
    ]
    line = OcrLine(
        "Complexity per Layer Sequential Maximum Path Length",
        (218, 88, 615, 103),
        tuple(OcrWord(text, (x0, 88, x1, 103)) for text, x0, x1 in words),
    )
    assert [text for text, _ in _pieces(line)] == [
        "Complexity per Layer",
        "Sequential",
        "Maximum Path Length",
    ]
    assert _pieces(ENCODER[0]) == [(ENCODER[0].text, ENCODER[0].box)]  # no words: as it is
