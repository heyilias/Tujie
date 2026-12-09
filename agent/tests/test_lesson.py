"""The narrator's lesson (hook, analogy) and its motion cues, checked against the drawing."""

from __future__ import annotations

import json
from typing import Any

from tests.conftest import FIXTURES, offline_container, role_model
from tests.test_live_pipeline import ATTENTION_SPEC, ROUTE_FLOW, _replies, _request, _run
from tujie_agent.config import Settings
from tujie_agent.contracts import ScriptEvent, Spec
from tujie_agent.pipeline.lesson import clean_lesson, clean_motion, spec_edges

FLOW = Spec.model_validate_json(ATTENTION_SPEC)  # e1 → e2 → e3 → e4
TABLE = Spec.model_validate_json(
    (FIXTURES / "specs" / "table_results.json").read_text(encoding="utf-8")
)
FIGURE = Spec.model_validate_json(
    (FIXTURES / "specs" / "figure_loss_curve.json").read_text(encoding="utf-8")
)
READS = {"e1": "dot product", "e2": "scaled by 1/√d_k", "e3": "softmax", "e4": "weighted sum"}


def motion(raw: dict[str, Any], spec: Spec = FLOW, reads: dict[str, str] = READS) -> Any:
    found = clean_motion(raw, spec, reads)
    return None if found is None else found.model_dump(exclude_none=True)


def test_the_drawings_arrows_are_its_edges() -> None:
    assert spec_edges(FLOW) == {("e1", "e2"), ("e2", "e3"), ("e3", "e4")}
    assert spec_edges(TABLE) == set()


def test_a_valid_cue_passes_unchanged() -> None:
    assert motion({"action": "flow", "targets": ["e1", "e2"]}) == {
        "action": "flow",
        "targets": ["e1", "e2"],
    }
    assert motion({"action": "callout", "targets": ["e2"], "label": "keeps softmax soft"}) == {
        "action": "callout",
        "targets": ["e2"],
        "label": "keeps softmax soft",
    }
    assert motion({"action": "transform", "targets": ["e3", "e4"]})["action"] == "transform"
    assert motion({"action": "show", "targets": ["e1"]}) == {"action": "show", "targets": ["e1"]}


def test_flow_follows_the_arrows() -> None:
    # Reversed: turned round to the arrow's direction.
    assert motion({"action": "flow", "targets": ["e2", "e1"]})["targets"] == ["e1", "e2"]
    # No arrow between them: both are singled out instead.
    assert motion({"action": "flow", "targets": ["e1", "e3"]}) == {
        "action": "focus",
        "targets": ["e1", "e3"],
    }
    # One end only: a focus.
    assert motion({"action": "flow", "targets": ["e1"]})["action"] == "focus"
    # A drawing without arrows (a table): any two elements may flow.
    assert motion({"action": "flow", "targets": ["e1", "e2"]}, TABLE)["action"] == "flow"


def test_unknown_actions_and_targets_are_dropped() -> None:
    assert motion({"action": "spin", "targets": ["e1"]}) is None
    assert motion({"action": "focus", "targets": ["e9"]}) is None
    assert motion({"action": "focus", "targets": ["e9", "e1", "e1"]})["targets"] == ["e1"]
    many = motion({"action": "focus", "targets": ["e1", "e2", "e3", "e4"]})
    assert many["targets"] == ["e1", "e2", "e3"]
    assert motion("flow") is None  # type: ignore[arg-type]
    assert motion({"action": "focus", "targets": "e1"}) is None


def test_labels_are_kept_only_where_they_mean_something_and_fit() -> None:
    long = "a label that is much too long to fit beside it"
    assert motion({"action": "callout", "targets": ["e2"], "label": long})["action"] == "focus"
    assert motion({"action": "callout", "targets": ["e2"]})["action"] == "focus"
    assert motion({"action": "callout", "targets": ["e2"], "label": "缩放让分布更平缓"})["label"]
    assert "label" not in motion({"action": "compare", "targets": ["e1", "e2"], "label": long})
    assert "label" not in motion({"action": "focus", "targets": ["e1"], "label": "x"})


def test_count_needs_a_number_and_trace_needs_a_figure() -> None:
    assert motion({"action": "count", "targets": ["e2"]})["action"] == "count"  # "1/√d_k"
    assert motion({"action": "count", "targets": ["e3"]})["action"] == "focus"
    assert motion({"action": "trace", "targets": ["e3"]})["action"] == "focus"
    callout = FIGURE.elements[2].id
    assert motion({"action": "trace", "targets": [callout]}, FIGURE, {})["action"] == "trace"
    assert motion({"action": "compare", "targets": ["e1"]})["action"] == "focus"


def test_the_lesson_needs_a_hook_and_is_kept_short() -> None:
    assert clean_lesson(None) is None
    assert clean_lesson({"analogy": "Like a library."}) is None
    assert clean_lesson({"hook": "  "}) is None
    lesson = clean_lesson({"hook": "Each word pulls in  the words it needs.", "analogy": 3})
    assert lesson is not None
    assert (lesson.hook, lesson.analogy) == ("Each word pulls in the words it needs.", None)
    rambling = "Attention is short. " + "and then it goes on " * 10
    cut = clean_lesson({"hook": rambling})
    assert cut is not None and cut.hook == "Attention is short."
    endless = clean_lesson({"hook": "word " * 40})
    assert endless is not None and endless.hook.endswith("…") and len(endless.hook.split()) == 24


LESSON_SCRIPT = json.dumps(
    {
        "lesson": {
            "hook": "Attention lets each word pull in the words it needs.",
            "analogy": "Like a librarian matching your question to book labels.",
        },
        "segments": [
            {
                "element_id": "e1",
                "say": "Each query is compared with every key to score the match.",
                "note": "q·k → match",
                "motion": {"action": "focus", "targets": ["e1"]},
            },
            {
                "element_id": "e2",
                "say": "Dividing keeps the scores small, so softmax stays soft.",
                "note": "÷√dₖ",
                "motion": {"action": "flow", "targets": ["e2", "e1"]},
            },
            {
                "element_id": "e3",
                "say": "Softmax turns scores into shares that add up to one.",
                "note": "Σ = 1",
                "motion": {"action": "transform", "targets": ["e2", "e3"]},
            },
            {
                "element_id": "e4",
                "say": "Each word ends up with a blend of the values it needs.",
                "note": "blend of values",
                "motion": {"action": "trace", "targets": ["e4"]},
            },
        ],
    },
    ensure_ascii=False,
)


async def test_the_lesson_is_sent_before_the_beats_and_kept_after(
    live_settings: Settings,
) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW, LESSON_SCRIPT], filler=[ATTENTION_SPEC])
    container, clients = offline_container(live_settings, replies)
    recorder, ctx = await _run(container, _request())

    scripts = [e for e in recorder.events if isinstance(e, ScriptEvent)]
    assert scripts[0].lesson is None  # the source words, before the narrator answers
    first_taught = next(i for i, s in enumerate(scripts) if s.lesson is not None)
    # The lesson arrives before any explanation is written, and stays on every later event.
    assert all(not s.say for s in scripts[first_taught].segments)
    assert all(s.lesson == scripts[first_taught].lesson for s in scripts[first_taught:])
    final = scripts[-1]
    assert final.lesson is not None and final.lesson.hook.startswith("Attention lets")
    assert ctx.lesson == final.lesson
    motions = {
        s.element_id: s.motion.model_dump(exclude_none=True) for s in final.segments if s.motion
    }
    assert motions == {
        "e1": {"action": "focus", "targets": ["e1"]},
        "e2": {"action": "flow", "targets": ["e1", "e2"]},  # turned round to the arrow
        "e3": {"action": "transform", "targets": ["e2", "e3"]},
        "e4": {"action": "focus", "targets": ["e4"]},  # no trace outside a figure
    }

    # The narrator sees the drawing's type, arrows and the selection, to pick the motions.
    payload = json.loads(clients[role_model(live_settings, "narrator")].calls[1][1].content)
    assert payload["type"] == "flow"
    assert payload["edges"] == [["e1", "e2"], ["e2", "e3"], ["e3", "e4"]]
    assert payload["source"]
