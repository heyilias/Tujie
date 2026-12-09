"""Displayed equations as Windows OCR leaves them (no layout model): the crop is still a formula,
so it skips the router and the chooser, and the filler reads the equation from the picture."""

from __future__ import annotations

import base64
import json

from tests.conftest import FIXTURES, offline_container, role_model
from tujie_agent.adapters.ocr import FakeOcrEngine
from tujie_agent.config import Settings
from tujie_agent.container import Adapters
from tujie_agent.contracts import ExplainRequest
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.ingest import looks_like_displayed_equation
from tujie_agent.ports.ocr import OcrLine

CROP = (0, 0, 860, 190)
WHERE = OcrLine("where P(A) is the prior, P(B I A) the likelihood, P(B) the", (28, 96, 760, 114))
REST = OcrLine("probability of A after observing B.", (29, 132, 298, 150))


def test_an_equation_number_at_the_right_edge() -> None:
    # eq-bayes: OCR read nothing of the equation but its number.
    assert looks_like_displayed_equation([OcrLine("(1)", (806, 40, 829, 58)), WHERE, REST], CROP)


def test_where_lines_under_an_empty_band_or_under_symbols() -> None:
    assert looks_like_displayed_equation([WHERE, REST], CROP)  # eq-michaelis: band at the top
    symbols = [OcrLine("— — yc log pc", (316, 30, 504, 58)), OcrLine("L", (292, 32, 306, 52))]
    assert looks_like_displayed_equation([*symbols, WHERE, REST], CROP)  # eq-cross-entropy


def test_tables_and_prose_are_not_equations() -> None:
    header = [
        OcrLine(text, (x, 40, x + 50, 56))
        for text, x in (("Method", 41), ("Params", 179), ("Acc.", 276), ("(96)", 318))
    ]
    assert not looks_like_displayed_equation(header, (0, 0, 560, 260))  # a "(%)" header
    prose = [
        OcrLine(
            "Dropout randomly zeroes activations during training, in the region", (0, 0, 800, 18)
        ),
        OcrLine(
            "where the network would otherwise co-adapt its units to each other.", (0, 30, 800, 48)
        ),
    ]
    assert not looks_like_displayed_equation(prose, (0, 0, 820, 60))
    assert not looks_like_displayed_equation([OcrLine("(1)", (20, 0, 40, 18)), *prose], CROP)


async def test_an_equation_crop_goes_to_the_formula_filler_with_no_extra_call(
    claude_settings: Settings,
) -> None:
    lines = [OcrLine("softmax(z)i = exp(zD / exp(zj)", (200, 30, 500, 58))]
    lines += [OcrLine("(2)", (640, 34, 670, 54)), WHERE]
    claude = role_model(claude_settings, "filler")
    spec = (FIXTURES / "specs" / "formula_kinetic_energy.json").read_text(encoding="utf-8")
    container, clients = offline_container(
        claude_settings, {claude: [spec, "{}"]}, Adapters(ocr=FakeOcrEngine(lines))
    )
    crop = base64.b64encode(b"png").decode()
    ctx = RequestContext(
        request_id="eq", request=ExplainRequest(screen_rect=[0, 0, 689, 154], crop_png_base64=crop)
    )
    await container.orchestrator.run(ctx, EventBus())
    assert ctx.source is not None and [r.kind for r in ctx.source.regions] == ["formula"]
    assert ctx.route is not None and ctx.route.visual_type == "formula"
    assert "no router call: a formula region" in ctx.notes
    assert "formula read by the filler from the crop (no vision call)" in ctx.notes
    system, user = clients[claude].calls[0]  # the first call is the filler's: no vision call
    assert "Visual: formula" in system.content and user.image_png_base64 == crop
    assert (
        "where P(A) is the prior" in json.loads(user.content.split("\n\n", 1)[1])["source"]["text"]
    )
