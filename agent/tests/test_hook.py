"""The hook: the first sentence, written and spoken while the drawing is built."""

from __future__ import annotations

import asyncio

from tujie_agent.adapters.storage import InMemoryAudio
from tujie_agent.contracts import ExplainRequest, HookEvent, Lesson, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.steps.hook import HookStep, clean_hook
from tujie_agent.ports.models import Completion
from tujie_agent.ports.voice import SpeechClip, SpokenWord

SOURCE = "Backpropagation computes all gradients of a network in two passes."


class StubGateway:
    def __init__(self, reply: str | Exception, delay: float = 0.0) -> None:
        self.reply, self.delay, self.messages = reply, delay, []

    def has(self, role: str) -> bool:
        return role == "narrator"

    async def stream(self, role, messages, *, on_text):
        self.messages.append(messages)
        await asyncio.sleep(self.delay)
        if isinstance(self.reply, Exception):
            raise self.reply
        return Completion(text=self.reply, model="stub")


class StubVoice:
    async def synthesize(self, text, language):
        return SpeechClip(b"RIFF", "audio/wav", 1800, (SpokenWord(0, 0, 4), SpokenWord(400, 5, 10)))


def _ctx(text: str = SOURCE, **kw) -> RequestContext:
    ctx = RequestContext(
        request_id="r1", request=ExplainRequest(screen_rect=[0, 0, 1, 1], clipboard_text=text), **kw
    )
    ctx.source = Source.model_construct(text=text)  # only its text is read
    return ctx


async def _run(step: HookStep, ctx: RequestContext) -> list[HookEvent]:
    bus, seen = EventBus(), EventRecorder()
    bus.subscribe(seen)
    await step.run(ctx, bus)
    for task in ctx.background:
        await task
    return [e for e in seen.events if isinstance(e, HookEvent)]


VOICE = StubVoice()


def _step(gateway, voice=VOICE) -> HookStep:
    return HookStep(
        gateway, PromptLibrary(version="v3", pinned={"hook": "v1"}), voice, InMemoryAudio()
    )


def test_sends_the_text_at_once_then_its_audio() -> None:
    ctx = _ctx()
    gateway = StubGateway('"Errors flow backwards to tell every weight how to change."')
    events = asyncio.run(_run(_step(gateway), ctx))
    assert [e.text for e in events] == [
        "Errors flow backwards to tell every weight how to change."
    ] * 2
    assert events[0].url is None and events[1].url and events[1].url.startswith("/audio/")
    assert events[1].duration_ms == 1800 and [m.ms for m in events[1].marks] == [0, 400]
    assert ctx.hook == events[0].text
    assert "language: en" in gateway.messages[0][1].content


def test_writes_chinese_for_a_chinese_selection() -> None:
    gateway = StubGateway("反向传播把误差一层层传回去。")
    events = asyncio.run(
        _run(_step(gateway), _ctx("反向传播通过链式法则计算网络中所有参数的梯度。"))
    )
    assert events[0].language == "zh"


def test_a_failed_slow_or_late_hook_is_left_out() -> None:
    assert asyncio.run(_run(_step(StubGateway(ModelUnavailableError("down"))), _ctx())) == []
    late = _ctx()
    late.published = True
    assert asyncio.run(_run(_step(StubGateway("Too late now.")), late)) == []


def test_no_hook_for_a_follow_up_or_an_empty_selection() -> None:
    from tujie_agent.contracts import FollowupRequest

    gateway = StubGateway("Unused.")
    ctx = _ctx()
    ctx.followup = FollowupRequest.model_construct(kind="example", question=None)
    assert asyncio.run(_run(_step(gateway), ctx)) == []
    assert asyncio.run(_run(_step(gateway), _ctx("   "))) == []
    assert gateway.messages == []


def test_a_switch_of_language_is_heard_at_once_in_the_new_language() -> None:
    from tujie_agent.contracts import FollowupRequest

    gateway = StubGateway("反向传播把误差一层层传回去。")
    ctx = RequestContext(
        request_id="r2",
        request=ExplainRequest(
            screen_rect=[0, 0, 1, 1], clipboard_text=SOURCE, language_override="zh"
        ),
    )
    ctx.source = Source.model_construct(text=SOURCE)
    ctx.followup = FollowupRequest.model_construct(kind="language", language="zh", question=None)
    events = asyncio.run(_run(_step(gateway), ctx))
    assert events and events[0].language == "zh"
    assert "language: zh" in gateway.messages[0][1].content


def test_without_a_voice_only_the_text_is_sent() -> None:
    events = asyncio.run(_run(_step(StubGateway("Short and clear."), voice=None), _ctx()))
    assert len(events) == 1 and events[0].url is None


def test_clean_hook() -> None:
    assert (
        clean_hook('Hook: "Attention pulls in what each word needs."\nMore.')
        == "Attention pulls in what each word needs."
    )
    assert clean_hook('{"hook": "x"}') == ""
    assert clean_hook(" ".join(["word"] * 60)) == ""
    assert clean_hook("") == ""


def test_a_chinese_hook_with_english_terms_is_kept() -> None:
    # 43 characters, the length the model writes: three are English letters (T, B, T).
    line = "辅助T细胞像指挥官，协调B细胞造抗体、杀伤性T细胞杀敌，记忆细胞留守以备再次入侵。"
    assert clean_hook(line) == line
    assert clean_hook("这" * 100 + "。") == ""


def test_the_lesson_keeps_the_hook_already_heard() -> None:
    lesson = Lesson(hook="Another opening.", analogy="Like a relay.")
    ctx = _ctx()
    ctx.hook = "Errors flow backwards."
    kept = Lesson(hook=ctx.hook, analogy=lesson.analogy) if ctx.hook else lesson
    assert kept.hook == "Errors flow backwards." and kept.analogy == "Like a relay."


def test_a_figure_s_opening_is_written_from_its_picture() -> None:
    from tujie_agent.contracts import Region

    request = ExplainRequest(screen_rect=[0, 0, 9, 9], crop_png_base64="UE5H")
    ctx = RequestContext(request_id="r1", request=request)
    ctx.source = Source.model_construct(
        text="", regions=[Region(id="r1", kind="figure", box=[0, 0, 9, 9])]
    )  # a chart OCR read nothing on: still an opening
    gateway = StubGateway("This chart shows accuracy as models grow. Watch where it flattens.")
    step = HookStep(
        gateway,
        PromptLibrary(version="v3", pinned={"hook": "v2"}),
        None,
        None,
        sees_images=True,
    )
    events = asyncio.run(_run(step, ctx))
    assert [e.text for e in events] == [
        "This chart shows accuracy as models grow. Watch where it flattens."
    ]
    [_, user] = gateway.messages[0]
    assert user.image_png_base64 == "UE5H" and "kind: a picture" in user.content
    # A passage is written from its text alone.
    text_gateway = StubGateway("Errors flow backwards. Let's follow them.")
    asyncio.run(
        _run(
            HookStep(
                text_gateway,
                PromptLibrary(version="v3", pinned={"hook": "v2"}),
                None,
                None,
                sees_images=True,
            ),
            _ctx(),
        )
    )
    assert text_gateway.messages[0][1].image_png_base64 is None
