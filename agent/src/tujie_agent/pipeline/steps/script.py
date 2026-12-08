"""The narration script: for each element, what is read, said and written on the glass.

Runs after publish. For each element, in drawing order:

- `read`: the element's source words, taken from its grounding (the words OCR found on screen)
  or from its anchor; never from a model, so what is read aloud is what is on screen;
- `say` and `note`: written by the narrator model in one call, length-checked here.

If the model fails, or skips an element, that element gets a script built from its label, so
the glass and the voice always have something to show. Without a gateway (the offline fixture
profile) every element gets that labelled script.
"""

from __future__ import annotations

import json

from tujie_agent.contracts import (
    CellAnchor,
    Element,
    GroundingResult,
    LinesAnchor,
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
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.spec_json import extract_object
from tujie_agent.pipeline.steps.narrate import body_order
from tujie_agent.pipeline.words import is_cjk, join_words
from tujie_agent.ports.models import Message

SAY_MAX_CHARS = 220
NOTE_MAX_WORDS = 10
NOTE_MAX_CJK = 16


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
        source_language = detect_language(ctx.source.text if ctx.source else "", spec.language)

        written = await self._write(ctx, spec, order, reads)
        segments: list[ScriptSegment] = []
        for element in order:
            read = reads[element.id]
            words = grounding[element.id].words if element.id in grounding else None
            say, note = written.get(element.id, (element.label, element.label))
            segments.append(
                ScriptSegment(
                    element_id=element.id,
                    read=read,
                    read_language=source_language if read else None,
                    say=short_say(drop_repeat(say, read)) or short_say(note) or element.label,
                    note=short_note(note) or short_note(element.label),
                    words=list(words or []) if read else [],
                )
            )
        ctx.script = segments
        await bus.publish(
            ScriptEvent(
                event="script",
                request_id=ctx.request_id,
                language=spec.language,
                segments=segments,
            )
        )

    async def _write(
        self, ctx: RequestContext, spec: Spec, order: list[Element], reads: dict[str, str]
    ) -> dict[str, tuple[str, str]]:
        """(say, note) by element id from the narrator model; {} if there is none or it fails."""
        if self._gateway is None or self._prompts is None:
            return {}
        payload = {
            "language": spec.language,
            "title": spec.title,
            "summary": spec.summary,
            "elements": [
                {"id": e.id, "label": e.label, "kind": e.kind, "read": reads[e.id]} for e in order
            ],
        }
        messages = [
            Message(role="system", content=self._prompts.text("script.v1.md")),
            Message(role="user", content=json.dumps(payload, ensure_ascii=False)),
        ]
        try:
            # Streamed so the whole script gets the narrator's stream time limit (one call
            # writes every element's lines), not the short limit of one narration sentence.
            completion = await self._gateway.stream("narrator", messages, on_text=_ignore)
        except Exception as error:
            code = error.code if isinstance(error, TuJieError) else type(error).__name__
            ctx.notes.append(f"script model failed ({code}); labels are used")
            return {}
        ctx.record(completion)
        return parse_script(completion.text, {e.id for e in order})


async def _ignore(_text: str) -> None:
    """The script is used whole, once it has arrived."""


def parse_script(text: str, known: set[str]) -> dict[str, tuple[str, str]]:
    try:
        raw = extract_object(text).get("segments", [])
    except (ValueError, json.JSONDecodeError):
        return {}
    out: dict[str, tuple[str, str]] = {}
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        element_id = str(item.get("element_id", ""))
        say, note = str(item.get("say", "")).strip(), str(item.get("note", "")).strip()
        if element_id in known and element_id not in out and say:
            out[element_id] = (say, note)
    return out
