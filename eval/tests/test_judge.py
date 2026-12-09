from __future__ import annotations

import asyncio
import json
from typing import Any

from tujie_eval.dataset import load_dataset
from tujie_eval.judge import (
    CRITERIA,
    RUBRIC,
    explanation,
    judge_runs,
    parse_scores,
    summarize_verdicts,
    to_markdown,
)
from tujie_eval.report import build_report, compare
from tujie_eval.report import to_markdown as to_report_markdown


def _run(item_id: str, *, lesson: bool = True) -> dict[str, Any]:
    spec = {
        "type": "flow",
        "title": "Attention",
        "summary": "Each word gathers what it needs from the others.",
        "elements": [
            {"id": "e1", "label": "Query meets keys", "kind": "source"},
            {"id": "e2", "label": "Softmax weights", "kind": "source"},
        ],
    }
    first = {
        "event": "script",
        "segments": [
            {"element_id": "e1", "read": "QK^T", "say": "", "note": ""},
            {"element_id": "e2", "read": "softmax", "say": "", "note": ""},
        ],
    }
    last: dict[str, Any] = {
        "event": "script",
        "segments": [
            {"element_id": "e1", "read": "QK^T", "say": "Each word asks a question.", "note": "?"},
            {
                "element_id": "e2",
                "read": "softmax",
                "say": "Scores become shares that add up to one.",
                "note": "Σ=1",
                "motion": {"action": "flow", "targets": ["e1", "e2"]},
            },
        ],
    }
    if lesson:
        last["lesson"] = {"hook": "Words look at each other.", "analogy": "Like a search."}
    events = [
        {"t_ms": 1, "event": {"event": "spec_final", "spec": spec, "source": {"text": "QK^T"}}},
        {"t_ms": 2, "event": first},
        {"t_ms": 3, "event": last},
        {"t_ms": 4, "event": {"event": "done"}},
    ]
    return {"id": item_id, "status": "done", "events": events}


def test_the_explanation_is_rebuilt_from_the_last_script_event() -> None:
    explained = explanation(_run("a"))
    assert explained is not None
    assert explained["lesson"]["hook"] == "Words look at each other."
    assert [b["say"] for b in explained["beats"]] == [
        "Each word asks a question.",
        "Scores become shares that add up to one.",
    ]
    assert explained["beats"][1]["motion"]["action"] == "flow"
    assert "lesson" not in (explanation(_run("b", lesson=False)) or {})
    assert explanation({"id": "c", "events": []}) is None


def test_scores_are_parsed_strictly() -> None:
    good = json.dumps({c: 4 for c in CRITERIA} | {"comment": "ok"})
    assert parse_scores("Here: " + good) == {c: 4 for c in CRITERIA} | {"comment": "ok"}
    assert parse_scores(json.dumps({c: 4 for c in CRITERIA[:-1]})) is None
    assert parse_scores(json.dumps({c: 7 for c in CRITERIA})) is None
    assert parse_scores("no json") is None


def test_the_judge_summary_has_means_best_and_worst() -> None:
    runs = [_run("a"), _run("b", lesson=False), {"id": "c", "events": []}]
    replies = {"Words look": 5, "": 2}
    seen: list[str] = []

    async def fake(system: str, user: str) -> tuple[str, int, int]:
        assert system == RUBRIC
        seen.append(user)
        score = replies["Words look"] if "Words look" in user else replies[""]
        return json.dumps({c: score for c in CRITERIA} | {"comment": "c"}), 1000, 100

    verdicts = asyncio.run(judge_runs(runs, fake))
    assert len(seen) == 2  # no call for the run without an explanation
    judged = summarize_verdicts(verdicts, runs)
    assert judged["n"] == 2 and judged["calls"] == 2
    assert judged["means"]["intuition"] == 3.5
    assert judged["best"][0]["id"] == "a" and judged["worst"][0]["id"] == "b"
    assert judged["cost_cny"] > 0
    text = "\n".join(to_markdown(judged))
    assert "hook: Words look at each other." in text
    assert "[flow e1,e2]" in text


def test_a_failed_judge_call_is_recorded_not_raised() -> None:
    async def broken(system: str, user: str) -> tuple[str, int, int]:
        raise RuntimeError("down")

    verdicts = asyncio.run(judge_runs([_run("a")], broken))
    judged = summarize_verdicts(verdicts, [_run("a")])
    assert judged["n"] == 0 and judged["failed"][0]["id"] == "a"
    assert judged["means"]["beats"] is None


def test_the_report_and_the_comparison_show_the_judge() -> None:
    labels = load_dataset()[:1]
    runs = [{**_run(labels[0].id), "id": labels[0].id}]
    a = build_report(labels, runs, {"label": "v2", "url": "u", "duration_s": 1})
    b = build_report(labels, runs, {"label": "v3", "url": "u", "duration_s": 1})
    for report, score in ((a, 2), (b, 4)):

        async def fake(system: str, user: str, score: int = score) -> tuple[str, int, int]:
            return json.dumps({c: score for c in CRITERIA}), 10, 10

        report["judge"] = summarize_verdicts(asyncio.run(judge_runs(runs, fake)), runs)
    assert "## Explanation quality" in to_report_markdown(b)
    assert "Judge: Overall | 2.00 | 4.00 | +2.00" in compare(a, b)
