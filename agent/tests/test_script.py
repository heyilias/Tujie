"""The narration script step: what is read (from the screen), said and written on the glass."""

from __future__ import annotations

import json

from tests.conftest import FIXTURES, offline_container, role_model
from tests.test_live_pipeline import (
    ATTENTION_SPEC,
    ROUTE_FLOW,
    SCRIPT,
    _replies,
    _request,
    _run,
)
from tujie_agent.config import Settings
from tujie_agent.contracts import GroundedWord, GroundingResult, ScriptEvent, Spec
from tujie_agent.pipeline.steps.script import (
    Written,
    drop_repeat,
    join_words,
    parse_script,
    read_text,
    short_note,
    short_say,
)

SPEC = Spec.model_validate_json(
    (FIXTURES / "specs" / "flow_attention.json").read_text(encoding="utf-8")
)


def _word(text: str) -> GroundedWord:
    return GroundedWord(text=text, box=[0, 0, 1, 1])


def test_screen_words_are_joined_with_spaces_only_between_latin_words() -> None:
    assert join_words(["weighted", "sum", "of", "values"]) == "weighted sum of values"
    assert join_words(["注", "意", "力"]) == "注意力"
    assert join_words(["用", "GPU", "训", "练"]) == "用GPU训练"


def test_what_is_read_comes_from_the_screen_then_the_anchor_never_for_added_elements() -> None:
    element = SPEC.elements[3]
    words = [_word(w) for w in ("weighted", "sum", "of", "the", "values")]
    on_screen = GroundingResult(element_id="e4", ok=True, words=words)
    assert read_text(element, on_screen) == "weighted sum of the values"
    assert read_text(element, None) == "weighted sum of the values"
    assert read_text(element, GroundingResult(element_id="e4", ok=False)) == element.anchor.quote  # type: ignore[union-attr]
    added = element.model_copy(update={"kind": "added", "anchor": None})
    assert read_text(added, None) == ""


def test_notes_and_sayings_are_kept_short() -> None:
    assert short_note("  scale  by √d. ") == "scale by √d"
    long_en = " ".join(f"w{n}" for n in range(14))
    assert short_note(long_en) == " ".join(f"w{n}" for n in range(10)) + "…"
    assert short_note("这是一个非常非常非常长的中文笔记内容超过限制").endswith("…")
    assert len(short_note("这是一个非常非常非常长的中文笔记内容超过限制")) == 16
    say = "First sentence is here. " * 20
    cut = short_say(say)
    assert len(cut) <= 220 and cut.endswith(".")


def test_the_model_reply_is_parsed_and_unknown_or_empty_segments_are_dropped() -> None:
    reply = json.dumps(
        {
            "segments": [
                {"element_id": "e1", "say": "Compare the query.", "note": "q·k"},
                {"element_id": "e9", "say": "Not an element.", "note": "x"},
                {"element_id": "e2", "say": "", "note": "empty"},
                {"element_id": "e1", "say": "Duplicate.", "note": "dup"},
            ]
        }
    )
    assert parse_script(reply, {"e1", "e2"}) == (None, {"e1": Written("Compare the query.", "q·k")})
    assert parse_script("not json at all", {"e1"}) == (None, {})
    with_lesson = json.dumps(
        {
            "lesson": {"hook": "Words look at each other.", "analogy": ""},
            "segments": [{"element_id": "e1", "say": "So.", "motion": {"action": "show"}}],
        }
    )
    lesson, written = parse_script(with_lesson, {"e1"})
    assert lesson is not None and lesson.hook == "Words look at each other."
    assert lesson.analogy is None  # no honest analogy: none is shown
    assert written["e1"].motion == {"action": "show"}
    # The segments written inside an unclosed lesson are still found.
    nested = json.dumps({"lesson": {"hook": "H.", "segments": [{"element_id": "e1", "say": "S."}]}})
    lesson, written = parse_script(nested, {"e1"})
    assert lesson is not None and lesson.hook == "H." and written["e1"].say == "S."


async def test_the_script_event_reads_the_source_then_says_and_notes(
    live_settings: Settings,
) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW, SCRIPT], filler=[ATTENTION_SPEC])
    container, clients = offline_container(live_settings, replies)
    recorder, ctx = await _run(container, _request())

    scripts = [e for e in recorder.events if isinstance(e, ScriptEvent)]
    # First the source words to read (no model needed), then the script as it is written.
    assert [(s.read != "", s.say, s.note) for s in scripts[0].segments] == [(True, "", "")] * 4
    script = scripts[-1]
    assert [s.element_id for s in script.segments] == ["e1", "e2", "e3", "e4"]
    first = script.segments[0]
    assert first.read == "dot product of the query with each key"
    assert first.read_language == "en"
    assert (first.say, first.note) == ("why step 1 matters", "step 1")
    assert script.language == "en"  # no question: English
    assert ctx.script == script.segments

    names = [n for n in recorder.names if n != "trace"]
    assert names.index("spec_final") < names.index("script") < names.index("done")

    # The narrator is asked once for the whole script, with what each element reads.
    system, user = clients[role_model(live_settings, "narrator")].calls[1]
    assert "note" in system.content
    payload = json.loads(user.content)
    assert payload["elements"][3]["read"] == "weighted sum of the values"


async def test_without_a_script_reply_each_element_is_scripted_from_its_label(
    live_settings: Settings,
) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW, "{}"], filler=[ATTENTION_SPEC])
    container, _ = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request())
    script = [e for e in recorder.events if isinstance(e, ScriptEvent)][-1]
    assert (script.segments[0].say, script.segments[0].note) == ("计算相似度", "计算相似度")
    assert all(s.read for s in script.segments)


def test_an_explanation_that_starts_by_rereading_the_source_loses_the_repeat() -> None:
    assert (
        drop_repeat("叶绿素吸收光能。也就是说，光变成了化学能。", "叶绿素吸收光能")
        == "也就是说，光变成了化学能。"
    )
    assert drop_repeat("Light reactions: so the light is captured first.", "light reactions") == (
        "so the light is captured first."
    )
    assert drop_repeat("So the light is captured first.", "light reactions") == (
        "So the light is captured first."
    )
    assert drop_repeat("叶绿素吸收光能。", "叶绿素吸收光能") == ""
