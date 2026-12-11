from __future__ import annotations

from typing import Any

import pytest

from tujie_eval.dataset import Label
from tujie_eval.metrics import (
    char_accuracy,
    char_errors,
    coverage,
    explanation_text,
    find_fallback,
    parse_check_note,
    percentile,
    score_item,
    summarize,
    term_found,
)


def label(**overrides: Any) -> Label:
    base: dict[str, Any] = {
        "id": "x",
        "image": "x.png",
        "kind": "paragraph",
        "topic": "process",
        "expected_visual": "flow",
        "acceptable_visuals": ["stepper"],
        "language": "en",
        "key_terms": [["softmax"], ["dot product"], ["scaling", "scale"]],
        "source_text": "Attention uses a dot product.",
        "ocr_scored": True,
        "screen_rect": [0, 0, 100, 50],
    }
    return Label(**{**base, **overrides})


def arrivals(*events: tuple[float, dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"t_ms": t, "event": e} for t, e in events]


def trace(step: str, note: str | None = None, model: str | None = None) -> dict[str, Any]:
    return {
        "event": "trace",
        "request_id": "r",
        "step": step,
        "ms": 1,
        "note": note,
        "model": model,
    }


SPEC = {
    "type": "flow",
    "title": "How attention works",
    "summary": "Scale the dot product, then softmax.",
    "elements": [
        {
            "id": "e1",
            "label": "Dot product",
            "kind": "source",
            "anchor": {"quote": "a dot product"},
        },
        {"id": "e2", "label": "Softmax", "kind": "source", "anchor": {"quote": "scaling words"}},
    ],
    "body": {"steps": ["e1", "e2"]},
}
CARD = {
    "type": "text_card",
    "title": "Key points",
    "summary": "A drawing could not be made, so here are the key points of the selection.",
    "elements": [{"id": "e1", "label": "softmax dot product scaling", "kind": "source"}],
    "body": {"points": ["e1"]},
}


def final(spec: dict[str, Any], text: str = "Attention uses a dot product.") -> dict[str, Any]:
    return {
        "event": "spec_final",
        "spec": spec,
        "grounding": [{"element_id": e["id"], "ok": True} for e in spec["elements"]],
        "source": {"origin": "ocr", "text": text},
    }


def done(**extra: Any) -> dict[str, Any]:
    return {"event": "done", "request_id": "r", "total_ms": 900, "total_cost_cny": 0.01, **extra}


# ---------------------------------------------------------------- text helpers


def test_char_accuracy_ignores_whitespace_and_counts_edits() -> None:
    assert char_accuracy("a b\nc", "abc") == 1.0
    assert char_accuracy("abcdefghiX", "abcdefghij") == pytest.approx(0.9)
    assert char_accuracy("", "abc") == 0.0
    assert char_accuracy("way too long text", "ab") == 0.0  # clamped
    assert char_errors("abX", "abc") == (1, 3)


def test_char_accuracy_unifies_full_width_and_dashes() -> None:
    assert char_accuracy("ＡＢ—1", "AB-1") == 1.0


def test_term_found_matches_stems_at_word_starts() -> None:
    assert term_found("normaliz", "Layer normalization")
    assert term_found("gradient", "the gradients flow")
    assert not term_found("loss", "see the glossary")
    assert term_found("key-value", "emits key value pairs")
    assert term_found("Chain Rule", "apply the chain rule")
    assert term_found("自注意力", "多头自注意力层")
    assert term_found("O(", "costs O(n^2)")


def test_coverage_counts_groups_and_names_the_missing() -> None:
    value, missing = coverage([["softmax"], ["query", "Q vector"], ["key"]], "softmax of keys")
    assert value == pytest.approx(2 / 3)
    assert missing == ["query"]
    assert coverage([], "anything") == (1.0, [])


def test_explanation_text_leaves_out_quotes_and_read_text() -> None:
    text = explanation_text(SPEC, [{"read": "SOURCE WORDS", "say": "it rescales", "note": "n"}])
    assert "How attention works" in text and "it rescales" in text
    assert "a dot product" not in text  # the anchor's quote
    assert "SOURCE WORDS" not in text
    assert "e1" not in text.split()  # element ids in the body


def test_percentile_interpolates() -> None:
    assert percentile([], 50) is None
    assert percentile([5.0], 95) == 5.0
    assert percentile([1.0, 2.0, 3.0, 4.0], 50) == 2.5
    assert percentile([float(v) for v in range(1, 101)], 95) == pytest.approx(95.05)


def test_parse_check_note() -> None:
    assert parse_check_note("2 of 5 anchors not found") == (2, 5)
    assert parse_check_note(None) is None


def test_find_fallback_reads_the_orchestrator_note() -> None:
    traces = [
        trace("check", "3 of 4 anchors not found"),
        trace("publish", "publish failed (ungrounded): ungrounded: 3 of 4; x; showing a text card"),
    ]
    assert find_fallback(traces) == ("publish", "ungrounded")
    cut = [trace("fill", "fill failed (model_unavailable): OPENDEV_API_KEY is not set in")]
    assert find_fallback(cut) is None
    assert find_fallback(cut, card_shown=True) == ("fill", "model_unavailable")
    after = [trace("narrate", "narrate failed (tts); the answer stays as shown")]
    assert find_fallback(after, card_shown=True) is None


# ---------------------------------------------------------------- one item


def test_a_clean_first_try() -> None:
    timings = {"routed_ms": 300, "first_partial_ms": 800, "spec_final_ms": 2000, "done_ms": 2500}
    run = {
        "status": "done",
        "events": arrivals(
            (320.0, {"event": "routed", "visual_type": "flow", "language": "en"}),
            (900.0, {"event": "spec_partial", "spec": {}}),
            (1000.0, trace("check")),
            (1001.0, trace("repair")),
            (2100.0, final(SPEC)),
            (2200.0, {"event": "script", "segments": [{"say": "then rescale", "note": ""}]}),
            (2600.0, done(timings=timings)),
        ),
    }
    score = score_item(label(), run)
    assert score.status == "done"
    assert score.route_exact and score.route_acceptable and score.final_acceptable
    assert score.first_try is True
    assert (score.anchors_failed_first, score.anchors_total) == (0, 2)
    assert not score.fallback
    assert score.coverage == 1.0  # softmax, dot product, rescale (scale stem)
    assert score.ocr_accuracy == 1.0
    assert score.latency("routed") == (300.0, "server")
    assert score.latency("first_audio") == (None, None)
    assert score.cost_cny == 0.01
    assert score.problems == []


def test_without_server_timings_the_arrival_times_are_used() -> None:
    run = {
        "status": "done",
        "events": arrivals(
            (320.0, {"event": "routed", "visual_type": "stepper"}),
            (700.0, {"event": "audio"}),
            (950.0, done()),
        ),
    }
    score = score_item(label(), run)
    assert score.route_exact is False and score.route_acceptable is True
    assert score.latency("routed") == (320.0, "client")
    assert score.latency("first_audio") == (700.0, "client")
    assert score.latency("done") == (900.0, "server")  # done.total_ms


def test_a_fallback_after_check_fails_the_first_try_and_zeroes_coverage() -> None:
    run = {
        "status": "done",
        "events": arrivals(
            (10.0, {"event": "routed", "visual_type": "flow"}),
            (20.0, trace("check", "2 of 2 anchors not found")),
            (30.0, final(CARD)),
            (31.0, trace("publish", "publish failed (ungrounded): ...; showing a text card")),
            (40.0, done()),
        ),
    }
    score = score_item(label(), run)
    assert score.fallback and score.fallback_step == "publish"
    assert score.first_try is False
    assert (score.anchors_failed_first, score.anchors_total) == (2, 2)
    assert score.final_type == "text_card" and score.final_acceptable is False
    assert score.coverage == 0.0 and score.coverage_raw == 1.0
    assert any("fallback" in p for p in score.problems)


def test_a_fallback_before_check_has_no_first_try() -> None:
    run = {
        "status": "done",
        "events": arrivals(
            (10.0, {"event": "routed", "visual_type": "flow"}),
            (20.0, trace("fill", "fill failed (model_unavailable): no key; showing a text card")),
            (21.0, trace("check")),
            (30.0, final(CARD)),
            (40.0, done()),
        ),
    }
    score = score_item(label(), run)
    assert score.fallback and score.fallback_step == "fill"
    assert score.first_try is None


def test_a_repair_is_not_a_first_try_pass() -> None:
    run = {
        "status": "done",
        "events": arrivals(
            (10.0, {"event": "routed", "visual_type": "flow"}),
            (20.0, trace("check", "1 of 2 anchors not found")),
            (25.0, trace("repair", "repaired", model="claude-sonnet-5-5")),
            (30.0, final(SPEC)),
            (40.0, done()),
        ),
    }
    score = score_item(label(), run)
    assert score.first_try is False and score.repaired and not score.fallback


def test_an_error_and_a_timeout() -> None:
    error = {"event": "error", "code": "ocr_empty", "message": "no text"}
    scored = score_item(label(), {"status": "error", "events": arrivals((5.0, error))})
    assert scored.status == "error" and scored.error_code == "ocr_empty"
    assert scored.coverage is None and scored.first_try is None
    timeout = score_item(label(), {"status": "timeout", "error": "slow", "events": []})
    assert timeout.status == "timeout" and timeout.problems == ["timeout: slow"]


def test_unscored_ocr_items_get_no_accuracy() -> None:
    run = {"status": "done", "events": arrivals((1.0, final(SPEC, "garbage")), (2.0, done()))}
    assert score_item(label(ocr_scored=False), run).ocr_accuracy is None
    accuracy = score_item(label(), run).ocr_accuracy
    assert accuracy is not None and accuracy < 0.2


# ---------------------------------------------------------------- the run


def test_summarize_counts_rates_over_known_values() -> None:
    clean = {
        "status": "done",
        "events": arrivals(
            (100.0, {"event": "routed", "visual_type": "flow"}),
            (110.0, trace("check")),
            (200.0, final(SPEC)),
            (300.0, done()),
        ),
    }
    timeout = {"status": "timeout", "events": []}
    summary = summarize([score_item(label(), clean), score_item(label(id="y"), timeout)])
    assert summary["items"] == 2
    assert summary["completed"] == {"value": 0.5, "num": 1, "den": 2}
    assert summary["routing_exact"] == {"value": 1.0, "num": 1, "den": 1}
    assert summary["first_try_grounding"]["den"] == 1
    assert summary["timeouts"]["num"] == 1
    assert summary["latency_ms"]["routed"] == {
        "n": 1,
        "p50": 100.0,
        "p95": 100.0,
        "source": "client",
    }
    assert summary["cost_cny"]["total"] == 0.01


def test_tables_and_code_must_be_read_as_such() -> None:
    def run_with(kinds: list[str]) -> dict[str, Any]:
        spec_final = final(SPEC)
        spec_final["source"]["regions"] = [{"kind": k} for k in kinds]
        return {"status": "done", "events": arrivals((1.0, spec_final), (2.0, done()))}

    table = label(kind="table", expected_visual="table", acceptable_visuals=[])
    assert score_item(table, run_with(["table"])).kind_detected is True
    missed = score_item(table, run_with(["text"]))
    assert missed.kind_detected is False and "read as text, not table or figure" in missed.problems
    # The table tour: ingest makes a table screenshot a figure region on purpose.
    assert score_item(table, run_with(["figure"])).kind_detected is True
    code = label(kind="code", expected_visual="code_trace", acceptable_visuals=[])
    assert score_item(code, run_with(["figure"])).kind_detected is False
    assert score_item(label(), run_with(["text"])).kind_detected is None
