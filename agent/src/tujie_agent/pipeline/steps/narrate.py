from __future__ import annotations

import asyncio
import heapq
import itertools
import json
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Literal

from tujie_agent.contracts import (
    AudioEvent,
    Language,
    ScriptSegment,
    Spec,
    SpecPartialEvent,
    StreamEvent,
    WordMark,
)
from tujie_agent.gateway import ModelGateway
from tujie_agent.language import detect_language
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import TuJieError
from tujie_agent.pipeline.events import EventBus, Subscriber
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.script_feed import ScriptFeed
from tujie_agent.pipeline.spec_json import extract_object
from tujie_agent.pipeline.spoken_math import looks_like_equation, speakable, speakable_words
from tujie_agent.pipeline.words import join_words, word_spans
from tujie_agent.ports.models import Message
from tujie_agent.ports.storage import AudioRepo
from tujie_agent.ports.voice import SpeechClip, SpokenWord, TtsEngine

MAX_SEGMENT_CHARS = 200
TTS_CONCURRENCY = 3
EARLY_READS = 4
"""Source elements whose words are spoken while the filler still writes: the first clip is
ready when the drawing is, even with a voice that takes seconds to answer."""


def clip_key(text: str, language: str) -> tuple[str, str]:
    """Two texts that differ only in case, spacing or punctuation speak the same words."""
    return "".join(ch for ch in text.lower() if ch.isalnum()), language


@dataclass(frozen=True)
class Segment:
    element_id: str
    text: str
    language: Language | None = None
    """The voice's language; the drawing's when None."""
    part: Literal["read", "say"] | None = None
    screen_words: tuple[str, ...] = ()
    """For a read clip: the on-screen words its text was joined from, for the word marks."""


def reads_aloud(item: ScriptSegment, language: Language) -> bool:
    """The source words are read aloud only in the explanation's language: an English paper
    explained in Chinese is all Chinese (its words still light up on the page as it is said).
    An equation's OCR text is not read at all: symbol by symbol (and often garbled) it is noise,
    and the explanation after it says what it means."""
    return (
        bool(item.read)
        and (item.read_language or language) == language
        and not looks_like_equation(item.read)
    )


def spoken_read(
    text: str, words: tuple[str, ...], language: Language
) -> tuple[str, tuple[str, ...]]:
    """A read clip's text with its notation said in words ("p_c" → "p sub c"), and its screen
    words to match, word by word, so the highlights still line up."""
    if not words:
        return speakable(text, language), ()
    said = tuple(speakable_words(list(words), language))
    return join_words(list(said)), said


def clips_from_script(script: list[ScriptSegment], language: Language) -> list[Segment]:
    """Each element's source words read aloud (in the explanation's language), then its
    explanation."""
    clips: list[Segment] = []
    for item in script:
        if reads_aloud(item, language):
            read_in = item.read_language or language
            text, words = spoken_read(item.read, tuple(w.text for w in item.words or []), read_in)
            clips.append(Segment(item.element_id, text[:MAX_SEGMENT_CHARS], read_in, "read", words))
        if item.say:
            said = speakable(item.say, language)
            clips.append(Segment(item.element_id, said[:MAX_SEGMENT_CHARS], language, "say"))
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
    seen = mentioned_ids(spec.body, {e.id for e in spec.elements})
    return seen + [e.id for e in spec.elements if e.id not in seen]


def mentioned_ids(body: object, ids: set[str]) -> list[str]:
    """The ids of `ids` that a (possibly partial) body names, in order."""
    seen: list[str] = []

    def visit(value: object) -> None:
        if isinstance(value, str):
            if value in ids and value not in seen:
                seen.append(value)
        elif isinstance(value, list):
            for item in value:
                visit(item)
        elif isinstance(value, dict):
            for item in value.values():
                visit(item)

    visit(body)
    return seen


def _quote(element: dict[str, object]) -> str | None:
    """A source element's quote, when it is short enough to be one clip."""
    anchor = element.get("anchor")
    quote = anchor.get("quote") if isinstance(anchor, dict) else None
    if element.get("kind") != "source" or not isinstance(quote, str) or not quote.strip():
        return None
    return quote if len(quote) <= MAX_SEGMENT_CHARS else None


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
            segments.append(Segment(element_id, speakable(said, spec.language)[:MAX_SEGMENT_CHARS]))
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

    def observe(self, ctx: RequestContext) -> Subscriber | None:
        """Watches the filler's partial specs and starts speaking the source words (`read`
        clips) of the first EARLY_READS source elements as soon as each is written in full,
        before `spec_final`. Which comes first in the narration is not known yet (the body,
        written after the elements, decides), but every read clip is spoken anyway."""
        tts = self._tts
        if tts is None:
            return None
        started: set[str] = set()

        async def watch(event: StreamEvent) -> None:
            if not isinstance(event, SpecPartialEvent) or ctx.source is None:
                return
            if len(started) >= EARLY_READS:
                return
            elements = event.spec.get("elements")
            if not isinstance(elements, list):
                return
            # The last element may still be being written, until the reply moves on.
            complete = elements if ctx.elements_written else elements[:-1]
            fallback: Language = ctx.route.language if ctx.route else ctx.default_language
            language = detect_language(ctx.source.text, fallback)
            if language != fallback:
                return  # the source's words are not read aloud in another language
            for element in complete:
                if not isinstance(element, dict) or len(started) >= EARLY_READS:
                    continue
                element_id, quote = str(element.get("id", "")), _quote(element)
                if element_id in started or quote is None or looks_like_equation(quote):
                    continue
                # Said as its read clip will be, so that clip finds this one.
                quote = spoken_read(quote, tuple(quote.split()), language)[0]
                started.add(element_id)
                key = clip_key(quote, language)
                if key not in ctx.early_clips:
                    ctx.early_clips[key] = asyncio.create_task(tts.synthesize(quote, language))

        return watch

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
            if reads_aloud(item, language):
                read = clips_from_script([item.model_copy(update={"say": ""})], language)[0]
                clips.append((2 * index, _ready(read)))

            async def say(element_id: str = item.element_id) -> Segment | None:
                written = await feed.written(element_id)
                if not written.say:
                    return None
                said = speakable(written.say, language)
                return Segment(element_id, said[:MAX_SEGMENT_CHARS], language, "say")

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
            spoken_in = segment.language or language
            early = ctx.early_clips.pop(clip_key(segment.text, spoken_in), None)
            if early is not None:
                try:
                    return segment, await early  # started while the filler was writing
                except (TuJieError, asyncio.CancelledError):
                    pass  # speak it again below
            async with limit.slot(priority):
                try:
                    clip = await tts.synthesize(segment.text, spoken_in)
                except TuJieError as error:
                    return segment, error
                return segment, clip

        tasks = [asyncio.create_task(speak(priority, get)) for priority, get in clips]
        spoken = failures = 0
        engines: dict[str, int] = {}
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
                engines[clip.engine or "voice"] = engines.get(clip.engine or "voice", 0) + 1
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
                        text=segment.text,
                        marks=word_marks(segment, clip.words),
                    )
                )
        finally:
            for task in tasks:
                task.cancel()
        if engines:
            ctx.notes.append("voice: " + ", ".join(f"{n} x{c}" for n, c in engines.items()))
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
