"""A drawing the repairs could not fix keeps what fits the format (Dec 12, Table 2)."""

import json

from tujie_agent.pipeline.spec_json import salvage_spec


def _reply(body: dict[str, object]) -> str:
    return json.dumps(
        {
            "title": "Transformer tops BLEU",
            "summary": "s",
            "elements": [
                {"id": "e1", "label": "Models", "kind": "source", "anchor": {"box": [0, 0, 9, 9]}},
                {"id": "e2", "label": "BLEU", "kind": "source", "anchor": {"box": [9, 0, 19, 9]}},
            ],
            "body": body,
        }
    )


def test_unknown_fields_and_a_wrong_example_are_dropped_and_the_drawing_kept() -> None:
    body = {
        "region": "r1",
        "figure_kind": "table",
        "callouts": [
            {"element_id": "e1", "role": "other"},
            {"element_id": "e2", "role": "other", "label": "BLEU", "kind": "column"},
        ],
        "example": {"text": "BLEU", "vars": {"EN-DE": "BLEU score"}},
    }
    spec = salvage_spec(_reply(body), "figure", "en")
    assert spec is not None
    assert len(spec.body["callouts"]) == 2 and "label" not in spec.body["callouts"][1]


def test_nothing_is_salvaged_outside_the_body() -> None:
    reply = json.loads(_reply({"region": "r1", "callouts": [{"element_id": "e1"}]}))
    reply["elements"][0]["colour"] = "red"
    assert salvage_spec(json.dumps(reply), "figure", "en") is None
