"""Dropping ungrounded elements instead of a repair call: the body loses every reference to
them, and only a drawing that still holds together is published that way."""

from __future__ import annotations

import json

from tests.conftest import FIXTURES
from tujie_agent.contracts import Spec
from tujie_agent.pipeline.steps.repair import drop_elements, enough_left, prune_body


def _spec(name: str) -> Spec:
    return Spec.model_validate_json((FIXTURES / "specs" / name).read_text(encoding="utf-8"))


FIGURE = _spec("figure_loss_curve.json")


def test_references_are_removed_or_cleared() -> None:
    body = {
        "steps": ["e1", "e2", "e3"],
        "edges": [
            {"source": "e1", "target": "e2", "label_id": "e9"},
            {"source": "e2", "target": "e3"},
        ],
    }
    assert prune_body(body, {"e2"})["edges"] == [{"source": "e1", "target": "e3"}]
    labelled = prune_body(body, {"e9"})["edges"][0]
    assert labelled == {"source": "e1", "target": "e2", "label_id": None}
    figure = prune_body(FIGURE.body, {"e3", "e6"})
    assert [c["element_id"] for c in figure["callouts"]] == ["e1", "e2", "e4", "e5"]
    assert figure["takeaway"] is None and figure["region"] == "r1"


def test_a_figure_keeps_its_takeaway_and_two_callouts() -> None:
    assert enough_left(FIGURE, {"e5"})
    assert not enough_left(FIGURE, {"e6"})  # the takeaway is the figure's point
    assert not enough_left(FIGURE, {"e1", "e2", "e3"})  # half the elements gone
    trimmed = drop_elements(FIGURE, {"e5"})
    assert trimmed is not None and "e5" not in json.dumps(trimmed.body)


def test_at_least_sixty_percent_must_stay() -> None:
    flow = _spec("flow_attention.json")
    assert enough_left(flow, {"e2"})  # 3 of 4 stay
    assert not enough_left(flow, {"e2", "e3"})  # 2 of 4
