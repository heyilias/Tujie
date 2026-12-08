"""Latency benchmark: N requests through the in-process live pipeline with fake, delayed models.

No keys, no network. Each model call waits a time to first token, then streams its reply at a
set speed; TTS takes a fixed time per clip. It prints the median ms (from the request's start)
of each milestone of the `done` event's timings, per selection kind.

Run from agent/:
    uv run python scripts/bench_latency.py
    uv run python scripts/bench_latency.py -n 10 --delays router=300:150,filler=800:70 --tts-ms 350

`--delays role=ttft_ms:tokens_per_s,...` sets a role's delays (defaults below). Replies are the
fixture specs and a script of the size the narrator writes; tokens are counted like the gateway
estimates them (a CJK character, or ~4 other characters).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics
import sys
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

AGENT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AGENT / "src"))

from tujie_agent.adapters.voice.dashscope import pcm_to_wav  # noqa: E402
from tujie_agent.config import AGENT_DIR, ModelChoice, Settings, load_settings  # noqa: E402
from tujie_agent.container import Adapters, build_container  # noqa: E402
from tujie_agent.contracts import DoneEvent, ExplainRequest, Language, Spec  # noqa: E402
from tujie_agent.gateway.gateway import estimate_tokens  # noqa: E402
from tujie_agent.pipeline.context import RequestContext  # noqa: E402
from tujie_agent.pipeline.events import EventBus, EventRecorder  # noqa: E402
from tujie_agent.ports.models import Completion, Message, StreamItem, Usage  # noqa: E402
from tujie_agent.ports.voice import SpeechClip  # noqa: E402

FIXTURES = AGENT_DIR.parent / "contracts" / "fixtures"
MILESTONES = [
    "routed_ms",
    "first_partial_ms",
    "spec_final_ms",
    "first_script_ms",
    "first_audio_ms",
    "done_ms",
]
# Measured on OpenDev (claude-sonnet-4-6, streamed): ~2.1 s to the first token. Speed: a guess.
DEFAULT_DELAYS = {"router": (2100, 70.0), "filler": (2100, 70.0), "narrator": (2100, 70.0)}
# Selection kind -> (fixture source, the spec the fake filler writes for it)
SCENARIOS = {
    "text": ("attention_paragraph.json", "flow_attention.json"),
    "table": ("results_table.json", "table_results.json"),
    "code": ("softmax_code.json", "code_trace_softmax.json"),
}


@dataclass(frozen=True)
class Delay:
    ttft_ms: int
    tokens_per_s: float


def _read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _script_for(spec: Spec) -> str:
    return json.dumps(
        {
            "segments": [
                {
                    "element_id": e.id,
                    "say": f"This is why {e.label} matters for what comes next.",
                    "note": e.label[:14],
                }
                for e in spec.elements
            ]
        },
        ensure_ascii=False,
    )


class DelayedModel:
    """Answers like the real roles would, told apart by their system prompt, with delays."""

    def __init__(self, model: str, spec: Spec, spec_text: str, delays: dict[str, Delay]) -> None:
        self._model = model
        self._spec = spec
        self._spec_text = spec_text
        self._delays = delays

    @property
    def model(self) -> str:
        return self._model

    def _reply(self, messages: list[Message]) -> tuple[str, Delay]:
        system = messages[0].content
        if system.startswith("# TuJie narration script"):
            return _script_for(self._spec), self._delays["narrator"]
        if "router" in system.lower()[:200]:
            route = {"visual_type": self._spec.type, "main_region": "r1", "level": "standard"}
            return json.dumps(route), self._delays["router"]
        return self._spec_text, self._delays["filler"]

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        text, delay = self._reply(messages)
        tokens = estimate_tokens(text)
        await asyncio.sleep(delay.ttft_ms / 1000 + tokens / delay.tokens_per_s)
        return Completion(text=text, model=self._model, tokens_in=500, tokens_out=tokens)

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        text, delay = self._reply(messages)
        await asyncio.sleep(delay.ttft_ms / 1000)
        tokens = estimate_tokens(text)
        chunks = max(tokens // 2, 1)  # about two tokens a chunk
        size = -(-len(text) // chunks)
        for start in range(0, len(text), size):
            yield text[start : start + size]
            await asyncio.sleep(tokens / chunks / delay.tokens_per_s)
        yield Usage(500, tokens)


class DelayedTts:
    def __init__(self, ms: int) -> None:
        self._ms = ms

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        await asyncio.sleep(self._ms / 1000)
        duration = 60 * len(text)  # ~60 ms of speech a character
        return SpeechClip(pcm_to_wav(b"\0\0" * 16, 16000), "audio/wav", duration)


def _settings() -> Settings:
    settings = load_settings(AGENT_DIR / "config.yaml")
    return settings.model_copy(
        update={
            "pipeline": settings.pipeline.with_profile("live"),
            "storage": settings.storage.model_copy(update={"sqlite_path": None}),
        }
    )


async def run_once(kind: str, delays: dict[str, Delay], tts_ms: int) -> dict[str, int | None]:
    source_name, spec_name = SCENARIOS[kind]
    source_text = _read(FIXTURES / "sources" / source_name)["text"]
    spec_text = (FIXTURES / "specs" / spec_name).read_text(encoding="utf-8")
    spec = Spec.model_validate_json(spec_text)

    def factory(choice: ModelChoice) -> DelayedModel:
        return DelayedModel(choice.model, spec, spec_text, delays)

    container = build_container(
        _settings(), client_factory=factory, adapters=Adapters(tts=DelayedTts(tts_ms))
    )
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    request = ExplainRequest(screen_rect=[0, 0, 800, 400], clipboard_text=source_text)
    ctx = RequestContext(request_id=f"bench-{kind}", request=request, default_language="en")
    await container.orchestrator.run(ctx, bus)
    done = recorder.events[-1]
    if not isinstance(done, DoneEvent) or done.timings is None:
        raise SystemExit(f"{kind}: the run ended with {done.event}, not done with timings")
    return {name: getattr(done.timings, name) for name in MILESTONES}


def _parse_delays(text: str) -> dict[str, Delay]:
    delays = {role: Delay(ttft, tps) for role, (ttft, tps) in DEFAULT_DELAYS.items()}
    for part in filter(None, text.split(",")):
        role, _, value = part.partition("=")
        ttft, _, tps = value.partition(":")
        delays[role.strip()] = Delay(int(ttft), float(tps))
    return delays


def _median(values: list[int | None]) -> str:
    seen = [v for v in values if v is not None]
    return str(int(statistics.median(seen))) if seen else "-"


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("-n", type=int, default=5, help="runs per selection kind")
    parser.add_argument("--delays", default="", help="role=ttft_ms:tokens_per_s,...")
    parser.add_argument("--tts-ms", type=int, default=350, help="TTS time per clip")
    parser.add_argument("--kinds", default=",".join(SCENARIOS), help="text,table,code")
    args = parser.parse_args()
    delays = _parse_delays(args.delays)

    shown = ", ".join(f"{r} {d.ttft_ms} ms + {d.tokens_per_s:g} tok/s" for r, d in delays.items())
    print(f"fake delays: {shown}; TTS {args.tts_ms} ms a clip; p50 of {args.n} runs, ms\n")
    header = ["kind", *(m.removesuffix("_ms") for m in MILESTONES)]
    print("| " + " | ".join(header) + " |")
    print("|" + "---|" * len(header))
    for kind in filter(None, args.kinds.split(",")):
        runs = [await run_once(kind, delays, args.tts_ms) for _ in range(args.n)]
        row = [kind, *(_median([r[m] for r in runs]) for m in MILESTONES)]
        print("| " + " | ".join(row) + " |")


if __name__ == "__main__":
    asyncio.run(main())
