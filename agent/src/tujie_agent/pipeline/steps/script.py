"""The narration script: for each element, what is read, said and written on the glass.

Runs after publish. For each element, in drawing order:

- `read`: the element's source words, taken from its grounding (the words OCR found on screen)
  or from its anchor; never from a model, so what is read aloud is what is on screen;
- `say`, `note` and `motion` (the visual action played while `say` is spoken): written by the
  narrator model in one streamed call, length-checked and checked against the drawing here;
- the `lesson` (hook and analogy), which opens the narrator's reply and is sent with every
  `script` event from the moment it is written.

Speed: the reads need no model, so a first `script` event goes out at once with them (say and
note empty) and `narrate` starts speaking the source words while the narrator writes. The
narrator streams in the background (ctx.background); each element is parsed out of the stream
as soon as the next one starts, put in ctx.script_feed for `narrate`, and the whole script is
sent again (each `script` event replaces the previous one).

If the model fails, or skips an element, that element gets a script built from its label, so
the glass and the voice always have something to show. Without a gateway (the offline fixture
profile) every element gets that labelled script, in one `script` event.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from tujie_agent.contracts import (
    CellAnchor,
    Element,
    GroundingResult,
    Lesson,
    LinesAnchor,
    Motion,
    QuoteAnchor,
    ScriptEvent,
    ScriptSegment,
    Spec,
)
from tujie_agent.gateway import ModelGateway
from tujie_agent.language import detect_language
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import TuJieError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.inline_narration import InlineNarration
from tujie_agent.pipeline.lesson import clean_lesson, clean_motion, spec_edges
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.script_feed import ScriptFeed
from tujie_agent.pipeline.spec_json import extract_object, parse_partial
from tujie_agent.pipeline.spoken_math import is_prose
from tujie_agent.pipeline.steps.narrate import body_order
from tujie_agent.pipeline.words import is_cjk, join_words
from tujie_agent.ports.models import Message

SAY_MAX_CHARS = 220
NOTE_MAX_WORDS = 10
NOTE_MAX_CJK = 16
SOURCE_CHARS = 1500
"""The selection's text the narrator sees, to write the hook and the analogy from its meaning."""


def read_text(element: Element, grounding: GroundingResult | None) -> str:
    """What is read aloud for an element: its words on screen, else its anchor's text."""
    if element.kind == "added":
        return ""
    if grounding is not None and grounding.ok and grounding.words:
        return join_words([w.text for w in grounding.words])
    anchor = element.anchor
    if isinstance(anchor, QuoteAnchor | LinesAnchor):
        return anchor.quote
    if isinstance(anchor, CellAnchor):
        return anchor.value
    return ""


def short_note(text: str) -> str:
    """A note that fits beside the words: ≤ 16 Chinese characters or ≤ 10 words."""
    text = " ".join(text.split()).strip(" .。")
    if is_cjk(text):
        return text if len(text) <= NOTE_MAX_CJK else text[: NOTE_MAX_CJK - 1] + "…"
    words = text.split(" ")
    return text if len(words) <= NOTE_MAX_WORDS else " ".join(words[:NOTE_MAX_WORDS]) + "…"


def short_say(text: str) -> str:
    text = " ".join(text.split())
    if len(text) <= SAY_MAX_CHARS:
        return text
    cut = text[:SAY_MAX_CHARS]
    end = max(cut.rfind(". "), cut.rfind("。"), cut.rfind("！"), cut.rfind("？"))
    return cut[: end + 1] if end > SAY_MAX_CHARS // 2 else cut.rstrip() + "…"


def _norm(text: str) -> str:
    return "".join(ch for ch in text.lower() if ch.isalnum())


def drop_repeat(say: str, read: str) -> str:
    """`say` without a repeat of `read`, which the listener has just heard: the model sometimes
    starts the explanation by reading the source again (seen in Chinese). Empty if nothing else
    is left."""
    target = _norm(read)
    if len(target) < 2 or not _norm(say).startswith(target):
        return say
    seen = 0
    for index, ch in enumerate(say):
        if ch.isalnum():
            seen += 1
            if seen == len(target):
                rest = say[index + 1 :].lstrip(" ,.;:，。；：、！？!?-—")
                return rest
    return say


class ScriptStep:
    name = "script"

    def __init__(self, gateway: ModelGateway | None, prompts: PromptLibrary | None) -> None:
        self._gateway = gateway
        self._prompts = prompts

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        spec = ctx.spec
        if spec is None or not ctx.published:
            return
        by_id = {e.id: e for e in spec.elements}
        grounding = {g.element_id: g for g in ctx.grounding}
        order = [by_id[i] for i in body_order(spec)]
        reads = {e.id: read_text(e, grounding.get(e.id)) for e in order}
        if ctx.source is not None and any(r.kind == "formula" for r in ctx.source.regions):
            # An equation's OCR is not read aloud (it is symbols, often garbled); its "where"
            # lines are.
            reads = {i: (text if is_prose(text) else "") for i, text in reads.items()}
        source_language = detect_language(ctx.source.text if ctx.source else "", spec.language)
        edges = spec_edges(spec)

        def segment(
            element: Element, say: str, note: str, motion: Motion | None = None
        ) -> ScriptSegment:
            read = reads[element.id]
            words = grounding[element.id].words if element.id in grounding else None
            return ScriptSegment(
                element_id=element.id,
                read=read,
                read_language=source_language if read else None,
                say=say,
                note=note,
                words=list(words or []) if read else [],
                motion=motion,
            )

        def finished(element: Element, written: Written) -> ScriptSegment:
            read = reads[element.id]
            return segment(
                element,
                short_say(drop_repeat(written.say, read))
                or short_say(written.note)
                or element.label,
                short_note(written.note) or short_note(element.label),
                clean_motion(written.motion, spec, reads, edges),
            )

        async def publish(segments: list[ScriptSegment]) -> None:
            ctx.script = list(segments)
            await bus.publish(
                ScriptEvent(
                    event="script",
                    request_id=ctx.request_id,
                    language=spec.language,
                    segments=list(segments),
                    lesson=ctx.lesson,
                )
            )

        def labelled(element: Element) -> Written:
            return Written(element.label, element.label)

        if self._gateway is None or self._prompts is None:
            await publish([finished(e, labelled(e)) for e in order])
            return

        feed = ScriptFeed([segment(e, "", "") for e in order])
        ctx.script_feed = feed
        await publish(feed.segments)  # the source words to read, before any model call

        async def land(element_id: str, written: Written) -> None:
            if feed.is_written(element_id):
                return
            feed.write(finished(by_id[element_id], written))
            await publish(feed.segments)

        async def teach(lesson: Lesson) -> None:
            if ctx.lesson is None:
                # The hook the student already heard stays: one opening, never two.
                ctx.lesson = Lesson(hook=ctx.hook, analogy=lesson.analogy) if ctx.hook else lesson
                await publish(feed.segments)

        async def label_the_rest() -> None:
            missing = [e for e in order if not feed.is_written(e.id)]
            for element in missing:
                feed.write(finished(element, labelled(element)))
            if missing:
                await publish(feed.segments)

        # The filler's own narration fits only the spec it wrote: not a repaired, cached or
        # fallback one.
        inline = ctx.inline_narration
        if inline is not None and (ctx.repaired or ctx.cache_hit or ctx.fallback_used):
            inline = None
        ctx.background.append(
            asyncio.create_task(
                self._stream(ctx, spec, order, reads, edges, land, teach, label_the_rest, inline)
            )
        )
        ctx.notes.append(
            "the narration streams in the filler's reply; the voice starts with the source"
            if inline is not None
            else "narrator streams in the background; the voice starts with the source"
        )

    async def _stream(
        self,
        ctx: RequestContext,
        spec: Spec,
        order: list[Element],
        reads: dict[str, str],
        edges: set[tuple[str, str]],
        land: Callable[[str, Written], Awaitable[None]],
        teach: Callable[[Lesson], Awaitable[None]],
        label_the_rest: Callable[[], Awaitable[None]],
        inline: InlineNarration | None = None,
    ) -> None:
        """Streams the narrator: the lesson is sent as soon as it is written (the reply opens
        with it), then each element lands as soon as it is complete. Never raises: whatever the
        model did not write gets its label, so `narrate` never waits forever."""
        assert self._gateway is not None and self._prompts is not None
        known = {e.id for e in order}
        payload = {
            "language": spec.language,
            "type": spec.type,
            "title": spec.title,
            "summary": spec.summary,
            "source": ctx.source.text[:SOURCE_CHARS] if ctx.source else "",
            "elements": [
                {"id": e.id, "label": e.label, "kind": e.kind, "read": reads[e.id]} for e in order
            ],
            "edges": sorted([a, b] for a, b in edges),
        }
        messages = [
            Message(role="system", content=self._prompts.text("script.v1.md")),
            Message(role="user", content=json.dumps(payload, ensure_ascii=False)),
        ]
        buffer: list[str] = []
        taught = False

        async def on_text(chunk: str) -> None:
            nonlocal taught
            buffer.append(chunk)
            text = "".join(buffer)
            if not taught and '"segments"' in text:
                # The lesson comes first: once the segments begin, it is written in full.
                taught = True
                lesson = clean_lesson((parse_partial(text) or {}).get("lesson"))
                if lesson is not None:
                    await teach(lesson)
            if "{" not in chunk:
                return  # an element is complete only once the next one opens
            items = _segments(parse_partial(text))
            for element_id, written in _valid(items[:-1], known):
                await land(element_id, written)

        try:
            if inline is not None:
                # Written by the filler after the spec: followed as it streams, no model call.
                seen = ""

                async def on_whole(text: str) -> None:
                    nonlocal seen
                    chunk, seen = text[len(seen) :] if text.startswith(seen) else text, text
                    if chunk:
                        await on_text(chunk)

                text = await inline.follow(on_whole)
                lesson, script = parse_script(text, known) if text else (None, {})
                if script:
                    if lesson is not None:
                        await teach(lesson)
                    for element_id, written in script.items():
                        await land(element_id, written)
                    return
                ctx.notes.append("the filler's narration was unusable; the narrator writes it")
                buffer.clear()
                taught = False
            # Streamed: the whole script gets the narrator's stream time limit.
            completion = await self._gateway.stream("narrator", messages, on_text=on_text)
            ctx.record(completion)
            lesson, script = parse_script(completion.text, known)
            if lesson is not None:
                await teach(lesson)
            for element_id, written in script.items():
                await land(element_id, written)
        except Exception as error:
            code = error.code if isinstance(error, TuJieError) else type(error).__name__
            ctx.notes.append(f"script model failed ({code}); labels are used")
        finally:
            await label_the_rest()


@dataclass(frozen=True)
class Written:
    """What the narrator wrote for one element, before it is checked and cut to length."""

    say: str
    note: str
    motion: object = None


def _segments(reply: dict[str, Any] | None) -> list[Any]:
    """The reply's segments: at the top level, or inside the lesson when the model forgot to
    close it first (seen: `{"lesson":{"hook":...,"analogy":...,"segments":[...]}}`)."""
    if not reply:
        return []
    raw = reply.get("segments")
    lesson = reply.get("lesson")
    if not isinstance(raw, list) and isinstance(lesson, dict):
        raw = lesson.get("segments")
    return raw if isinstance(raw, list) else []


def _valid(items: list[Any], known: set[str]) -> list[tuple[str, Written]]:
    """(element_id, what was written) of the usable items: a known element, something to say."""
    out: list[tuple[str, Written]] = []
    seen: set[str] = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        element_id = str(item.get("element_id", ""))
        say, note = str(item.get("say", "")).strip(), str(item.get("note", "")).strip()
        if element_id in known and element_id not in seen and say:
            seen.add(element_id)
            out.append((element_id, Written(say, note, item.get("motion"))))
    return out


def parse_script(text: str, known: set[str]) -> tuple[Lesson | None, dict[str, Written]]:
    """The lesson and each element's lines from the narrator's whole reply."""
    try:
        reply = extract_object(text)
    except (ValueError, json.JSONDecodeError):
        return None, {}
    return clean_lesson(reply.get("lesson")), dict(_valid(_segments(reply), known))
