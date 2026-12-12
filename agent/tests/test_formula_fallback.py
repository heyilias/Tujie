"""A formula whose quotes OCR garbled keeps its drawing (Dec 12, the paper's equations 1 and 2:
"FFN(x) = max(0, xW1 + b1)W2 + b2" read as "xlV1 + bl"; the request ended as a summary card)."""

import types

from tujie_agent.anchors import build_anchor_registry
from tujie_agent.contracts import Region, Source, Spec
from tujie_agent.pipeline.steps.check import SpecChecker
from tujie_agent.pipeline.steps.repair import RepairStep, demote_elements
from tujie_agent.visuals import build_visual_registry

OCR_TEXT = "FFN(x) = max((), xlV1 + bl)W'2 + b2 (2)"


def _source(kind: str) -> Source:
    region = Region.model_validate(
        {"id": "r1", "kind": kind, "text": OCR_TEXT, "box": [0, 0, 1, 1]}
    )
    return Source.model_validate(
        {
            "source_id": "s",
            "origin": "ocr",
            "text": OCR_TEXT,
            "regions": [region],
            "screen_rect": [0, 0, 580, 35],
            "document_id": "d",
        }
    )


def _spec() -> Spec:
    def el(i: int, label: str, quote: str) -> dict[str, object]:
        return {"id": f"e{i}", "label": label, "kind": "source", "anchor": {"quote": quote}}

    return Spec.model_validate(
        {
            "version": 1,
            "type": "formula",
            "title": "Feed-forward layer",
            "summary": "Two linear maps with a ReLU between.",
            "language": "en",
            "elements": [
                el(1, "Input x", "x W1 + b1"),  # as the model read the picture: not in the OCR
                el(2, "Second weights", "W2 + b2"),
                el(3, "Output", "FFN(x)"),  # found
            ],
            "body": {
                "latex": "\\mathrm{FFN}(x)=\\max(0, xW_1+b_1)W_2+b_2",
                "expression": "max(0, x * w1 + b1) * w2",
                "result_element_id": "e3",
                "variables": [
                    {"symbol": "x", "element_id": "e1", "min": -2, "max": 2, "default": 1},
                    {"symbol": "w1", "element_id": "e2", "min": -2, "max": 2, "default": 1},
                    {"symbol": "b1", "element_id": "e2", "min": -1, "max": 1, "default": 0},
                    {"symbol": "w2", "element_id": "e2", "min": -2, "max": 2, "default": 1},
                ],
            },
        }
    )


def _trim(kind: str) -> tuple[bool, types.SimpleNamespace]:
    checker = SpecChecker(build_visual_registry(), build_anchor_registry(90), 0.5)
    step = object.__new__(RepairStep)
    step._checker = checker  # type: ignore[attr-defined]
    ctx = types.SimpleNamespace(
        spec=_spec(), source=_source(kind), ocr_lines=[], grounding=[], problems=["x"], notes=[]
    )
    return step._trim(ctx), ctx  # type: ignore[arg-type]


def test_unfound_formula_quotes_are_kept_off_the_page_without_a_repair_call() -> None:
    kept, ctx = _trim("formula")
    assert kept and ctx.problems == []
    kinds = {e.id: e.kind for e in ctx.spec.elements}
    assert kinds == {"e1": "added", "e2": "added", "e3": "source"}
    assert ctx.spec.body["variables"][0]["element_id"] == "e1"  # the sliders stay


def test_in_prose_an_unfound_quote_still_goes_to_repair() -> None:
    kept, _ = _trim("text")  # a made-up quote in a paragraph is not excused
    assert not kept


def test_demoted_elements_lose_their_anchor_only() -> None:
    spec = demote_elements(_spec(), {"e1"})
    e1 = spec.elements[0]
    assert e1.kind == "added" and e1.anchor is None and e1.label == "Input x"


def test_softmax_in_an_expression_becomes_one_weight() -> None:
    from tujie_agent.pipeline.spec_json import one_softmax_weight

    assert one_softmax_weight("softmax(q * k / sqrt(d)) * v") == (
        "(exp(q * k / sqrt(d)) / (exp(q * k / sqrt(d)) + 1)) * v"
    )
    assert one_softmax_weight("x + 1") == "x + 1"
    assert one_softmax_weight("softmax(q") == "softmax(q"  # unbalanced: the checker says so
