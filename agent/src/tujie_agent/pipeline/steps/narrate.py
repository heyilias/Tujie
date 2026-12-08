from __future__ import annotations

import asyncio
import heapq
import itertools
import json
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Literal

from tujie_agent.contracts import AudioEvent, Language, ScriptSegment, Spec, WordMark
from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import TuJieError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.script_feed import ScriptFeed
from tujie_agent.pipeline.spec_json import extract_object
from tujie_agent.pipeline.words import word_spans
from tujie_agent.ports.models import Message
from tujie_agent.ports.storage import AudioRepo
from tujie_agent.ports.voice import SpeechClip, SpokenWord, TtsEngine

MAX_SEGMENT_CHARS = 200
TTS_CONCURRENCY = 3


@dataclass(frozen=True)
class Segment:
    element_id: str
    text: str
    language: Language | None = None
    """The voice's language; the drawing's when None."""
    part: Literal["read", "say"] | None = None
    screen_words: tuple[str, ...] = ()
    """For a read clip: the on-screen words its text was joined from, for the word marks."""


def clips_from_script(script: list[ScriptSegment], language: Language) -> list[Segment]:
    """Each element's source words read aloud, then its explanation."""
    clips: list[Segment] = []
    for item in script:
        if item.read:
            words = tuple(w.text for w in item.words or [])
            clips.append(
                Segment(
                    item.element_id,
                    item.read[:MAX_SEGMENT_CHARS],
                    item.read_language or language,
                    "read",
                    words,
                )
            )
        if item.say:
            clips.append(Segment(item.element_id, item.say[:MAX_SEGMENT_CHARS], language, "say"))
    return clips


def word_marks(clip: Segment, spoken: tuple[SpokenWord, ...]) -> list[WordMark]:
    """The voice's word timings, with the on-screen words each spoken word covers."""
    spans = word_spans(list(clip.screen_words)) if clip.screen_words else []
    return [
        WordMark(
            ms=word.ms,
            start=word.start,
            end=word.end,
            words=[
                i for i, (start, end) in enumerate(spans) if start < word.end and end > word.start
            ],
        )
        for word in spoken
    ]


def body_order(spec: Spec) -> list[str]:
    """Element ids in the order the drawing presents them (steps, events, points...), then any
    element the body does not mention."""
    seen: list[str] = []

    def visit(value: object) -> None:
        if isinstance(value, str):
            if value not in seen and any(e.id == value for e in spec.elements):
                seen.append(value)
        elif isinstance(value, list):
            for item in value:
                visit(item)
        elif isinstance(value, dict):
            for item in value.values():
                visit(item)

    visit(spec.body)
    return seen + [e.id for e in spec.elements if e.id not in seen]


def _ready(segment: Segment) -> Callable[[], Awaitable[Segment | None]]:
    async def get() -> Segment | None:
        return segment

    return get


def segments_from_reply(text: str, spec: Spec) -> list[Segment]:
    known = {e.id for e in spec.elements}
    try:
        raw = extract_object(text).get("segments", [])
    except (ValueError, json.JSONDecodeError):
        return []
    segments: list[Segment] = []
    used: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        element_id, said = str(item.get("element_id", "")), str(item.get("text", "")).strip()
        if element_id in known and element_id not in used and said:
            used.add(element_id)
            segments.append(Segment(element_id, said[:MAX_SEGMENT_CHARS]))
    order = body_order(spec)
    return sorted(segments, key=lambda s: order.index(s.element_id))


class PriorityLimiter:
    """At most `limit` holders at once; a free place goes to the waiter with the lowest
    priority number (the clip that plays soonest), not to whoever asked first."""

    def __init__(self, limit: int) -> None:
        self._free = limit
        self._waiting: list[tuple[int, int, asyncio.Future[None]]] = []
        self._order = itertools.count()

    @asynccontextmanager
    async def slot(self, priority: int) -> AsyncIterator[None]:
        if self._free > 0 and not self._waiting:
            self._free -= 1
        else:
            future: asyncio.Future[None] = asyncio.get_running_loop().create_future()
            heapq.heappush(self._waiting, (priority, next(self._order), future))
            try:
                await future
            except asyncio.CancelledError:
                if future.done() and not future.cancelled():
                    self._release()  # the place was handed over just as we were cancelled
                raise
        try:
            yield
        finally:
            self._release()

    def _release(self) -> None:
        while self._waiting:
            _, _, future = heapq.heappop(self._waiting)
            if not future.done():
                future.set_result(None)
                return
        self._free += 1


# A clip to speak: its place in the narration, and how to get its segment (None: no clip).
ClipSource = tuple[int, Callable[[], Awaitable[Segment | None]]]


class NarrateStep:
    """Speaks the narration script (each element's source words, then its explanation), or,
    without one, one segment per element written by the small model. Audio events are sent in
    narration order (the app plays them in arrival order) as soon as each clip is ready.

    Speed: with a streamed script (ctx.script_feed) every element's source words are spoken at
    once, while the narrator is still writing; each explanation is spoken as soon as it lands.
    The voice runs TTS_CONCURRENCY clips at a time, the clip that plays soonest first.

    Runs after publish: if it fails, the drawing is already shown (the orchestrator only notes it).
    """

    name = "narrate"

    def __init__(
        self,
        gateway: ModelGateway,
        prompts: PromptLibrary,
        tts: TtsEngine | None,
        audio: AudioRepo,
        tts_cny_per_10k_chars: float,
    ) -> None:
        self._gateway = gateway
        self._prompts = prompts
        self._tts = tts
        self._audio = audio
        self._tts_price = tts_cny_per_10k_chars

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        spec = ctx.spec
        if spec is None:
            return
        if self._tts is None:
            ctx.notes.append("no TTS configured; narration skipped")
            return
        feed = ctx.script_feed
        if feed is not None:
            clips = self._from_feed(feed, spec.language)
        else:
            if ctx.script:
                segments = clips_from_script(ctx.script, spec.language)
            else:
                segments = await self._write_segments(ctx, spec)
            if not segments:
                ctx.notes.append("narrator returned no usable segments")
                return
            clips = [(i, _ready(segment)) for i, segment in enumerate(segments)]
        await self._speak(ctx, bus, spec.language, clips)

    @staticmethod
    def _from_feed(feed: ScriptFeed, language: Language) -> list[ClipSource]:
        """Two places per element: its read (known now) and its say (once written)."""
        clips: list[ClipSource] = []
        for index, item in enumerate(feed.segments):
            if item.read:
                read = clips_from_script([item], language)[0]
                clips.append((2 * index, _ready(read)))

            async def say(element_id: str = item.element_id) -> Segment | None:
                written = await feed.written(element_id)
                if not written.say:
                    return None
                return Segment(element_id, written.say[:MAX_SEGMENT_CHARS], language, "say")

            clips.append((2 * index + 1, say))
        return clips

    async def _speak(
        self, ctx: RequestContext, bus: EventBus, language: Language, clips: list[ClipSource]
    ) -> None:
        tts = self._tts
        assert tts is not None
        limit = PriorityLimiter(TTS_CONCURRENCY)

        async def speak(
            priority: int, get: Callable[[], Awaitable[Segment | None]]
        ) -> tuple[Segment, SpeechClip | TuJieError] | None:
            segment = await get()
            if segment is None:
                return None
            async with limit.slot(priority):
                try:
                    clip = await tts.synthesize(segment.text, segment.language or language)
                except TuJieError as error:
                    return segment, error
                return segment, clip

        tasks = [asyncio.create_task(speak(priority, get)) for priority, get in clips]
        spoken = failures = 0
        try:
            for task in tasks:  # in narration order: the app plays clips as they arrive
                result = await task
                if result is None:
                    continue
                segment, clip = result
                spoken += 1
                if isinstance(clip, TuJieError):
                    failures += 1
                    continue
                ctx.cost_cny += len(segment.text) * self._tts_price / 10_000
                audio_id = self._audio.put(clip.audio, clip.mime_type)
                await bus.publish(
                    AudioEvent(
                        event="audio",
                        request_id=ctx.request_id,
                        element_id=segment.element_id,
                        url=f"/audio/{audio_id}",
                        duration_ms=clip.duration_ms,
                        part=segment.part,
                        marks=word_marks(segment, clip.words),
                    )
                )
        finally:
            for task in tasks:
                task.cancel()
        if failures:
            ctx.notes.append(f"TTS failed for {failures} of {spoken} segments")

    async def _write_segments(self, ctx: RequestContext, spec: Spec) -> list[Segment]:
        """Without a script: the narrator model writes one spoken segment per element."""
        payload = {
            "language": spec.language,
            "title": spec.title,
            "summary": spec.summary,
            "order": body_order(spec),
            "elements": [
                {"id": e.id, "label": e.label, "kind": e.kind, "term_en": e.term_en}
                for e in spec.elements
            ],
        }
        messages = [
            Message(role="system", content=self._prompts.text("narrator.v1.md")),
            Message(role="user", content=json.dumps(payload, ensure_ascii=False)),
        ]
        completion = await self._gateway.complete("narrator", messages, json_output=True)
        ctx.record(completion)
        return segments_from_reply(completion.text, spec)
