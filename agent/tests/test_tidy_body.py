"""Body slips with one obvious meaning are put right without a ~20 s repair call (Dec 11: an
architecture diagram's callouts had role "block", a flowchart's loop was written from/to)."""

from __future__ import annotations

from tujie_agent.pipeline.spec_json import tidy_body


def test_an_unknown_figure_role_is_other() -> None:
    body = {
        "callouts": [{"element_id": "e1", "role": "block"}, {"element_id": "e2", "role": "axis"}]
    }
    assert [c["role"] for c in tidy_body("figure", body)["callouts"]] == ["other", "axis"]


def test_from_to_edges_become_source_target() -> None:
    body = {
        "loops": [{"from": "e5", "to": "e2", "label": "repeat"}],
        "edges": [{"source": "e1", "target": "e2"}],
    }
    tidy = tidy_body("flow", body)
    assert tidy["loops"] == [{"source": "e5", "target": "e2", "label": "repeat"}]
    assert tidy["edges"] == [{"source": "e1", "target": "e2"}]


def test_a_figure_callouts_spoken_line_is_dropped() -> None:
    # GPT-4.1 (the backup to Claude) writes each callout's narration into the drawing as `say`;
    # the narration has its own step, so the line is dropped instead of costing a repair call.
    body = {"callouts": [{"element_id": "e1", "role": "other", "say": "Lower is better."}]}
    assert tidy_body("figure", body)["callouts"] == [{"element_id": "e1", "role": "other"}]


def test_a_quote_too_short_to_find_loses_its_anchor_not_the_drawing() -> None:
    from tujie_agent.pipeline.spec_json import drop_short_quotes

    # Dec 11: GPT-4.1 anchored the FFN formula's parts on "W2" and "b1"; the whole drawing failed.
    elements = [
        {"id": "e1", "anchor": {"quote": "W2"}},
        {"id": "e2", "anchor": {"quote": "延迟"}},
        {"id": "e3", "anchor": {"quote": "max(0, xW1"}},
        {"id": "e4", "anchor": {"region": "r1", "row": 0, "col": 1, "value": "4"}},
    ]
    drop_short_quotes(elements)
    assert [e["anchor"] for e in elements] == [
        None,
        None,
        {"quote": "max(0, xW1"},
        {"region": "r1", "row": 0, "col": 1, "value": "4"},
    ]


def test_an_undeclared_epsilon_is_its_usual_small_value() -> None:
    body = {
        "expression": "m / (sqrt(v) + epsilon)",
        "variables": [{"symbol": "m"}, {"symbol": "v"}],
    }
    assert tidy_body("formula", body)["expression"] == "m / (sqrt(v) + 1e-8)"
    # A declared epsilon (a slider) is left alone.
    body = {"expression": "x + eps", "variables": [{"symbol": "x"}, {"symbol": "eps"}]}
    assert tidy_body("formula", body)["expression"] == "x + eps"


def test_latex_written_into_json_without_doubled_backslashes_still_parses() -> None:
    from tujie_agent.pipeline.spec_json import extract_object

    # Dec 11: GPT-4.1's repair of Adam's update ("Invalid \escape"), so the drawing was lost.
    reply = (
        r'{"latex": "\theta_t = \theta_{t-1} - \alpha \hat{m}_t / (\sqrt{\hat{v}_t} + \epsilon)",'
    )
    reply += r' "note": "line one\nline two", "q": "say \"hi\""}'
    data = extract_object(reply)
    assert (
        data["latex"]
        == r"\theta_t = \theta_{t-1} - \alpha \hat{m}_t / (\sqrt{\hat{v}_t} + \epsilon)"
    )
    assert data["note"] == "line one\nline two"
    assert data["q"] == 'say "hi"'
    # A reply that parses is left as it is.
    assert extract_object('{"a": "tab\\there"}') == {"a": "tab\there"}
