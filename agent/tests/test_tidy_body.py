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


def test_a_formula_with_too_many_sliders_keeps_the_first_four() -> None:
    def var(symbol: str, default: float) -> dict[str, object]:
        return {"symbol": symbol, "element_id": symbol, "min": 0, "max": 1, "default": default}

    # Dec 11: GPT-4.1 gave Adam's update five sliders (four at most).
    body = {
        "expression": "theta - alpha * m / (sqrt(v) + epsilon)",
        "variables": [
            var("theta", 1),
            var("alpha", 0.001),
            var("epsilon", 1e-8),
            var("m", 0.1),
            var("v", 0.01),
        ],
        "plot": {"x": "v"},
    }
    tidy_body("formula", body)
    assert [v["symbol"] for v in body["variables"]] == ["theta", "alpha", "m", "v"]
    assert body["expression"] == "theta - alpha * m / (sqrt(v) + 1e-08)"

    body = {
        "expression": "a + b + c + d + e",
        "variables": [var(s, 2) for s in "abcde"],
        "plot": {"x": "e"},
    }
    tidy_body("formula", body)
    assert [v["symbol"] for v in body["variables"]] == ["a", "b", "c", "e"]
    assert body["expression"] == "a + b + c + 2.0 + e"


def test_a_shapeless_anchor_is_dropped_and_comparison_numbers_become_text() -> None:
    from tujie_agent.pipeline.spec_json import drop_short_quotes

    elements = [{"id": "e1", "anchor": {}}, {"id": "e2", "anchor": {"text": "the mean"}}]
    drop_short_quotes(elements)
    assert [e["anchor"] for e in elements] == [None, None]
    body = {"dimensions": [{"name": "accuracy", "values": [82, "79%"]}]}
    assert tidy_body("comparison", body)["dimensions"][0]["values"] == ["82", "79%"]


def test_a_plot_without_x_is_drawn_against_the_first_slider() -> None:
    body = {
        "expression": "a * b",
        "variables": [{"symbol": "a"}, {"symbol": "b"}],
        "plot": {"points": 100},
    }
    assert tidy_body("formula", body)["plot"] == {"points": 100, "x": "a"}


def test_a_transpose_mark_is_dropped_from_a_formula() -> None:
    body = {"expression": "q * k' / sqrt(d)", "variables": [{"symbol": s} for s in "qkd"]}
    assert tidy_body("formula", body)["expression"] == "q * k / sqrt(d)"


def test_a_callout_with_too_many_bars_keeps_the_first_and_last_rows() -> None:
    bars = [{"label": f"row {i}", "expr": str(i)} for i in range(10)]
    body = {"callouts": [{"element_id": "e1", "role": "other", "bars": bars}]}
    kept = tidy_body("figure", body)["callouts"][0]["bars"]
    assert [b["label"] for b in kept] == ["row 0", "row 1", "row 2", "row 7", "row 8", "row 9"]


def test_past_seven_callouts_the_rest_are_dropped() -> None:
    body = {"callouts": [{"element_id": f"e{i}", "role": "other"} for i in range(9)]}
    assert len(tidy_body("figure", body)["callouts"]) == 7


def test_past_twelve_marks_the_rest_are_dropped() -> None:
    marks = [{"box": [0, i, 10, i + 5], "grade": "good"} for i in range(14)]
    body = {"callouts": [{"element_id": "e1", "role": "other", "marks": marks}]}
    assert len(tidy_body("figure", body)["callouts"][0]["marks"]) == 12
