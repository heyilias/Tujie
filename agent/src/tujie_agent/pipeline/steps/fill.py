from __future__ import annotations

import asyncio
import json
from dataclasses import replace
from typing import Any

from tujie_agent.contracts import PROTOCOL_VERSION, RoutedEvent, SpecPartialEvent, VisualTypeName
from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.context import RequestContext, Route
from tujie_agent.pipeline.errors import (
    ModelTimeoutError,
    ModelUnavailableError,
    SpecInvalidError,
    UnsupportedContentError,
)
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.inline_narration import InlineNarration, split_reply
from tujie_agent.pipeline.plugins import VisualType
from tujie_agent.pipeline.prompts import PromptLibrary, compact_json
from tujie_agent.pipeline.source_view import source_view, spec_view
from tujie_agent.pipeline.spec_json import (
    complete_elements,
    extract_object,
    parse_partial,
    parse_spec,
)
from tujie_agent.ports.models import Completion, Message
from tujie_agent.registry import Registry

# The type a selection most often gets: the chooser's one worked example is of the first that
# is a choice (a figure's choices hold `figure`, a text's never do).
LIKELY_TYPES: tuple[VisualTypeName, ...] = (
    "figure",
    "flow",
    "concept_map",
    "comparison",
    "text_card",
)
EXAMPLES_LINE = "Worked examples from `contracts/fixtures` are appended below."

LANGUAGE_NAMES = {"zh": "Simplified Chinese (简体中文)", "en": "English"}

IMAGE_NOTE = (
    "The attached image is the selection itself, {w} x {h} pixels (box anchors use these "
    "pixels, origin at the top left). Look at it for layout, figures, equations and posts. "
    "Quotes still come only from source.text."
)


def image_size(ctx: RequestContext) -> tuple[int, int]:
    """The crop's size in pixels: the selection rectangle (screen pixels are crop pixels)."""
    rect = ctx.request.screen_rect
    return max(0, rect[2] - rect[0]), max(0, rect[3] - rect[1])


def followup_instruction(ctx: RequestContext) -> str | None:
    followup = ctx.followup
    if followup is None or ctx.previous_spec is None:
        return None
    if followup.kind == "example":
        return (
            "Keep every element of previous_spec unchanged (same ids, labels, anchors). Add 1 to 3 "
            "new elements with kind 'added' and no anchor that walk through one concrete worked "
            "example with real numbers or a real case, and reference them from the body where "
            "this visual type allows it. Return the whole spec."
        )
    if followup.kind == "language":
        return (
            f"Rewrite previous_spec in {LANGUAGE_NAMES[ctx.language]}: translate title, summary "
            "and every label. Keep ids, kinds, anchors (quotes stay exact text from the source) "
            "and the body unchanged. Return the whole spec."
        )
    return (
        "Answer the user's question about this source as a spec of the requested type. "
        "previous_spec is what the user saw before; reuse its anchors where they fit."
    )


# A filler reply that fails before its drawing is written is asked for once more, if it failed
# this early in the request (ms): later, the fallback card comes sooner than a second reply.
RETRY_BEFORE_MS = 28_000


class FillStep:
    """Strong model, streamed: fills the spec for the routed type. Each time another complete
    element arrives a `spec_partial` is sent, so the drawing grows while the model writes.

    When the filler's model can see images (`sees_images`), it also gets the selection's picture,
    to understand layout, figures, equations and posts. The OCR text stays the grounding truth:
    quotes are still checked against it. A text-only fallback model gets the same request
    without the picture (see adapters/models/capabilities.py).
    """

    name = "fill"

    def __init__(
        self,
        gateway: ModelGateway,
        prompts: PromptLibrary,
        visuals: Registry[str, VisualType],
        max_chars: int,
        *,
        sees_images: bool = False,
        narrates: bool = False,
    ) -> None:
        self._gateway = gateway
        self._prompts = prompts
        self._visuals = visuals
        self._max_chars = max_chars
        self._sees_images = sees_images
        self._narrates = narrates and prompts.has("narration_inline.v1.md")

    def image(self, ctx: RequestContext) -> str | None:
        """The selection's picture (base64 PNG) when the filler is to see it, else None."""
        if not self._sees_images or not ctx.request.crop_png_base64:
            return None
        width, height = image_size(ctx)
        return ctx.request.crop_png_base64 if width and height else None

    def _type_section(self, visual_type: str, examples: int, heading: str = "") -> str:
        visual = self._visuals.get(visual_type)
        text = heading + self._prompts.text(visual.prompt_file)
        pairs = self._prompts.examples(visual.name, limit=examples)
        for n, (source, spec) in enumerate(pairs, start=1):
            text += f"\n\n## Worked example {n}\n\nSource:\n{source}\n\nSpec:\n{spec}"
        return text

    def _rules_only(self, visual_type: str) -> str:
        rules = self._prompts.text(self._visuals.get(visual_type).prompt_file)
        rules = rules.replace(EXAMPLES_LINE, "").rstrip()
        return f"# Visual type `{visual_type}`\n\n{rules}"

    def _one_example(self, choices: tuple[VisualTypeName, ...]) -> str:
        """The shortest worked example of the likeliest type, its `type` key first (as the
        filler must write it): the filler sees one whole spec without ten in its prompt."""
        likely = next((t for t in LIKELY_TYPES if t in choices), choices[0])
        pairs = self._prompts.examples(likely, limit=10)
        if not pairs:
            return ""
        source, spec = min(pairs, key=lambda pair: len(pair[0]) + len(pair[1]))
        data = json.loads(spec)
        spec = compact_json({"type": data.pop("type"), **data})
        return f"# Worked example (`{likely}`)\n\nSource:\n{source}\n\nSpec:\n{spec}"

    def system_prompt(self, route: Route) -> str:
        prompt = self._spec_prompt(route)
        if self._narrates:
            # Last, after every rule and example of the spec: it is written after the spec too.
            prompt += "\n\n" + self._prompts.text("narration_inline.v1.md")
        return prompt

    def _spec_prompt(self, route: Route) -> str:
        # "system.v1.md" names the prompt; config picks the version that is served (v2).
        system = self._prompts.text("system.v1.md")
        if not route.choices:
            return system + "\n\n" + self._type_section(route.visual_type, examples=2)
        # The filler chooses: how to choose, every allowed type's rules (a few lines each) and
        # one worked example, in a fixed order. The prompt is byte-stable, so the provider's
        # prompt cache serves it, and about a third of the size with an example per type.
        parts = [system, self._prompts.text("choose_type.v1.md")]
        parts += [self._rules_only(visual_type) for visual_type in route.choices]
        parts.append(self._one_example(route.choices))
        return "\n\n".join(part for part in parts if part)

    def messages(self, ctx: RequestContext) -> list[Message]:
        assert ctx.source is not None and ctx.route is not None
        system = self.system_prompt(ctx.route)
        payload: dict[str, Any] = {
            "visual_type": None if ctx.route.choices else ctx.route.visual_type,
            **({"choices": list(ctx.route.choices)} if ctx.route.choices else {}),
            "language": ctx.route.language,
            "level": ctx.route.level,
            "main_region": ctx.route.main_region,
            "question": ctx.followup.question if ctx.followup else ctx.request.question,
            "source": source_view(ctx.source, self._max_chars),
        }
        if ctx.route.visual_type == "figure" and ctx.route.main_region in ctx.table_figures:
            payload["figure_kind"] = "table"  # a screenshot of a table: the table's tour
        instruction = followup_instruction(ctx)
        if instruction is not None and ctx.previous_spec is not None:
            payload["instruction"] = instruction
            payload["previous_spec"] = spec_view(ctx.previous_spec)
        image = self.image(ctx)
        content = json.dumps(payload, ensure_ascii=False)
        if image is not None:
            width, height = image_size(ctx)
            content = IMAGE_NOTE.format(w=width, h=height) + "\n\n" + content
        return [
            Message(role="system", content=system),
            Message(role="user", content=content, image_png_base64=image),
        ]

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        if ctx.route is not None and ctx.route.choices and ctx.spec is not None:
            await _settle_type(ctx, bus, ctx.spec.type)  # a cache hit of a chosen type
        if ctx.spec is not None:
            return  # cache hit
        if ctx.source is None or ctx.route is None:
            raise SpecInvalidError("fill ran before ingest and route")
        if not ctx.source.text.strip() and self.image(ctx) is None:
            # A figure with no readable text: without its picture there is nothing to explain.
            await _settle_type(ctx, bus, ctx.route.visual_type)
            raise UnsupportedContentError("a figure with no text, and the filler cannot see it")
        choices = ctx.route.choices
        fallback = ctx.route.visual_type
        for attempt in (1, 2):
            try:
                text = await self._attempt(ctx, bus, choices)
                break
            except (ModelTimeoutError, ModelUnavailableError) as error:
                # A reply that stalls or drops before the drawing is written (the proxy holds
                # some back, or cuts them) is asked for once more while there is time: a fresh
                # call usually streams, and a drawing late beats the text card.
                if attempt == 1 and ctx.elapsed_ms() < RETRY_BEFORE_MS:
                    ctx.notes.append(
                        f"the filler's reply failed ({error.code}) at {ctx.elapsed_ms()} ms: "
                        "asked again"
                    )
                    ctx.elements_written = False
                    continue
                await _settle_type(ctx, bus, fallback)  # the fallback card still follows `routed`
                raise
            except Exception:
                await _settle_type(ctx, bus, fallback)
                raise
        if ctx.route.choices:
            await _settle_type(ctx, bus, chosen_type(text, choices, fallback))
        route = ctx.route
        ctx.draft_text = text
        ctx.spec, ctx.problems = parse_spec(text, route.visual_type, route.language)

    async def _attempt(
        self, ctx: RequestContext, bus: EventBus, choices: tuple[VisualTypeName, ...]
    ) -> str:
        """One filler call: streams the reply (partial drawings on the bus), returns the spec's
        text once its part is written (the narration may stream on in the background)."""
        buffer: list[str] = []
        shown = 0
        inline = InlineNarration() if self._narrates else None
        spec_done = asyncio.Event()
        spec_text: list[str] = []

        async def on_text(chunk: str) -> None:
            nonlocal shown
            buffer.append(chunk)
            text = "".join(buffer)
            if inline is not None:
                parts = split_reply(text)
                if parts is not None:
                    # The spec's part is complete: hand it on; the narration streams on.
                    if not spec_text:
                        spec_text.append(parts[0])
                        spec_done.set()
                    await inline.update(parts[1])
                    return
            partial = parse_partial(text)
            if partial is None:
                return
            partial.pop("narration", None)
            assert ctx.route is not None
            if ctx.route.choices:
                chosen = partial.get("type")
                if chosen not in choices:
                    return  # no drawing until its type is known (the reply starts with it)
                await _settle_type(ctx, bus, chosen)
            route = ctx.route
            count = complete_elements(partial)
            # Once the body begins, every element is written in full (the last one too): sent
            # once more, without the half-written body, so the voice can start on all of them.
            finished = "body" in partial and not ctx.elements_written
            if count > shown or finished:
                shown = count
                if finished:
                    ctx.elements_written = True
                    partial.pop("body")
                partial.update(type=route.visual_type, language=route.language)
                await bus.publish(
                    SpecPartialEvent(event="spec_partial", request_id=ctx.request_id, spec=partial)
                )

        stream = asyncio.create_task(
            self._gateway.stream("filler", self.messages(ctx), on_text=on_text)
        )
        handed = asyncio.create_task(spec_done.wait())
        try:
            await asyncio.wait({stream, handed}, return_when=asyncio.FIRST_COMPLETED)
            if not stream.done() and inline is not None:
                # The spec is written and the narration still streams: it goes on in the
                # background (script follows it), the drawing does not wait for it.
                ctx.inline_narration = inline
                ctx.background.append(asyncio.create_task(_finish(ctx, stream, inline)))
                text = spec_text[0]
            else:
                completion = stream.result()  # a failed stream raises here
                ctx.record(completion)
                text = completion.text
                if inline is not None:
                    parts = split_reply(text)
                    if parts is not None:
                        await inline.update(parts[1])
                        ctx.inline_narration = inline
                        text = parts[0]
                    inline.finish(failed=parts is None)
        except BaseException:
            stream.cancel()
            raise
        finally:
            handed.cancel()
        return text


async def _finish(
    ctx: RequestContext, stream: asyncio.Task[Completion], inline: InlineNarration
) -> None:
    """The rest of the filler's reply, after the spec was handed on: the narration's end."""
    try:
        completion = await stream
    except Exception as error:
        ctx.notes.append(f"the narration in the filler's reply failed ({type(error).__name__})")
        inline.finish(failed=True)
        return
    ctx.record(completion)
    parts = split_reply(completion.text)
    if parts is not None:
        await inline.update(parts[1])
    inline.finish(failed=parts is None)


def chosen_type(
    text: str, choices: tuple[VisualTypeName, ...], fallback: VisualTypeName
) -> VisualTypeName:
    """The type the filler wrote in its reply, if it is one of `choices`; else `fallback`."""
    try:
        written = extract_object(text).get("type")
    except (ValueError, json.JSONDecodeError):
        return fallback
    return next((t for t in choices if t == written), fallback)


async def _settle_type(ctx: RequestContext, bus: EventBus, visual_type: str) -> None:
    """Once the filler has chosen (or failed to), the route gets that type and `routed` is sent.
    Does nothing when the type was already settled (by the router, or earlier)."""
    route = ctx.route
    if route is None or not route.choices:
        return
    chosen = next((t for t in route.choices if t == visual_type), route.visual_type)
    ctx.route = replace(route, visual_type=chosen, choices=(), reason="chosen by the filler")
    ctx.notes.append(f"the filler chose '{chosen}'")
    await bus.publish(
        RoutedEvent(
            event="routed",
            request_id=ctx.request_id,
            protocol_version=PROTOCOL_VERSION,
            visual_type=chosen,
            language=route.language,
        )
    )
