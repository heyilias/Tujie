"""The first sentence the user hears, long before the drawing.

As soon as the selection is read, a small fast call writes the explanation's core idea in one
sentence (measured on OpenDev: ~2.5 s). It is sent at once (`hook`, its text: the card shows
it), then spoken, and sent again with its audio. The drawing is built meanwhile; the narrator's
lesson keeps this hook, so the student never hears two different openings.

It runs in the background and never fails the request: a hook that comes too late (the drawing
is already out) or not at all is simply left out.
"""

from __future__ import annotations

import asyncio
import re

from tujie_agent.contracts import HookEvent, Language, WordMark
from tujie_agent.gateway import ModelGateway
from tujie_agent.language import detect_language
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import TuJieError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.spoken_math import speakable
from tujie_agent.ports.models import Message
from tujie_agent.ports.storage import AudioRepo
from tujie_agent.ports.voice import TtsEngine, urgent_voice

PROMPT = "hook.v2.md"
SOURCE_CHARS = 1200
WRITE_BUDGET_S = 8.0
"""Later than this, the drawing is about to arrive with the narrator's own lesson."""
IMAGE_BUDGET_S = 10.0
"""With the picture (a table, figure or formula): measured 5.0-6.5 s (Dec 2026); its drawing
comes at 9-20 s, so the opening is still heard well before it."""
MAX_WORDS = 56
# Chinese counted the way it is read: each character, and each English term in it, one unit.
# The prompt asks for 60 characters (two sentences); the model writes a little over, terms in
# English.
MAX_CJK = 90


def clean_hook(text: str) -> str:
    """The opening (two short sentences), without quotes or a label; empty when nothing usable
    came back."""
    line = next((part.strip() for part in text.strip().splitlines() if part.strip()), "")
    line = re.sub(r"^(hook|sentence|答)\s*[:：]\s*", "", line, flags=re.IGNORECASE)
    line = line.strip().strip("\"'“”‘’「」").strip()
    if not line or "{" in line:
        return ""
    cjk = sum(1 for ch in line if "一" <= ch <= "鿿")
    if cjk > 0:
        units = cjk + len(re.findall(r"[A-Za-z0-9]+", line))
        return line if units <= MAX_CJK else ""
    return line if len(line.split()) <= MAX_WORDS else ""


KIND_NAMES = {
    "text": "a passage",
    "figure": "a picture: a figure, chart, diagram or table",
    "table": "a table",
    "formula": "a formula",
    "code": "code",
}


def _kind(ctx: RequestContext) -> str:
    """The selection's main kind: a figure or table, a formula, code, else a passage."""
    kinds = [r.kind for r in getattr(ctx.source, "regions", None) or []]
    for kind in ("figure", "table", "formula", "code"):
        if kind in kinds:
            return kind
    return "text"


async def _ignore(_chunk: str) -> None:
    return None


class HookStep:
    name = "hook"

    def __init__(
        self,
        gateway: ModelGateway | None,
        prompts: PromptLibrary | None,
        tts: TtsEngine | None,
        audio: AudioRepo | None,
        sees_images: bool = False,
    ) -> None:
        self._gateway = gateway
        self._prompts = prompts
        self._tts = tts
        self._audio = audio
        self._sees_images = sees_images

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        source = ctx.source.text.strip() if ctx.source else ""
        kind = _kind(ctx)
        # A follow-up keeps its drawing on screen: nothing to wait through. A switch of
        # language is the exception: its first sentence is heard in the new language at once,
        # over the old drawing, while the drawing is rewritten.
        switching = ctx.followup is not None and ctx.followup.kind == "language"
        if (ctx.followup is not None and not switching) or not (source or kind == "figure"):
            return
        if self._gateway is None or self._prompts is None or not self._gateway.has("narrator"):
            return
        if not self._prompts.has(PROMPT):
            return
        language = ctx.request.language_override or detect_language(source, ctx.default_language)
        ctx.background.append(asyncio.create_task(self._hook(ctx, bus, source, kind, language)))
        ctx.notes.append("hook written in the background")

    async def _hook(
        self, ctx: RequestContext, bus: EventBus, source: str, kind: str, language: Language
    ) -> None:
        assert self._gateway is not None and self._prompts is not None
        # A table, figure or formula is often garbled by OCR: the opening sees its picture.
        image = ctx.request.crop_png_base64 if self._sees_images and kind != "text" else None
        head = f"language: {language}\nkind: {KIND_NAMES.get(kind, kind)}"
        if image is not None:
            head += "\n(the selection's picture is attached)"
        messages = [
            Message(role="system", content=self._prompts.text(PROMPT)),
            Message(
                role="user",
                content=f"{head}\n\n{source[:SOURCE_CHARS] or '(no text was read)'}",
                image_png_base64=image,
            ),
        ]
        try:
            # Streamed, like the measurement: the first token in ~2 s, the sentence right after.
            completion = await asyncio.wait_for(
                self._gateway.stream("narrator", messages, on_text=_ignore),
                IMAGE_BUDGET_S if image is not None else WRITE_BUDGET_S,
            )
        except (TimeoutError, TuJieError) as error:
            code = error.code if isinstance(error, TuJieError) else "timeout"
            ctx.notes.append(f"hook skipped ({code})")
            return
        ctx.record(completion)
        text = clean_hook(completion.text)
        if not text or ctx.published:
            why = (
                "too late" if ctx.published else "too long" if completion.text.strip() else "empty"
            )
            ctx.notes.append(f"hook skipped ({why})")
            return
        ctx.hook = text
        await bus.publish(
            HookEvent(event="hook", request_id=ctx.request_id, language=language, text=text)
        )
        if self._tts is None or self._audio is None:
            return
        said = speakable(text, language)  # "σ" as "sigma": the captions show what is heard
        try:
            with urgent_voice():  # heard first: ahead of the clips already waiting
                clip = await self._tts.synthesize(said, language)
        except TuJieError as error:
            ctx.notes.append(f"hook not spoken ({error.code})")
            return
        audio_id = self._audio.put(clip.audio, clip.mime_type)
        await bus.publish(
            HookEvent(
                event="hook",
                request_id=ctx.request_id,
                language=language,
                text=said,
                url=f"/audio/{audio_id}",
                duration_ms=clip.duration_ms,
                marks=[WordMark(ms=w.ms, start=w.start, end=w.end) for w in clip.words],
            )
        )
