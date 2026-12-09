"""An LLM judge of explanation quality: does the explanation teach, not just restate?

Opt-in (`run.py --judge`): one model call per explained item, so the plain eval stays cheap.
Each explanation is rebuilt from the recorded events (the final spec and the last script
event: lesson, labels, what is read, said and noted, and the motion cues) and scored 1-5 on a
fixed rubric (RUBRIC, versioned by RUBRIC_VERSION) against the selection's text:

- intuition: the opening gives the core idea in plain words;
- correctness: faithful to the selection;
- simplicity: plain words, short, jargon defined;
- analogy: an everyday analogy that maps onto the mechanism;
- beats: each spoken line adds understanding (no repeat of label or source), and the beats
  build to a takeaway.

The judge model is called through OpenDev (OPENDEV_BASE_URL, OPENDEV_API_KEY from the
environment or the repo-root .env) over Anthropic's Messages API, at temperature 0.
"""

from __future__ import annotations

import asyncio
import json
import re
import statistics
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import httpx

from tujie_eval.client import read_env_value

CRITERIA = ("intuition", "correctness", "simplicity", "analogy", "beats")
CRITERION_NAMES = {
    "intuition": "Intuition (the hook gives the core idea)",
    "correctness": "Correctness (faithful to the selection)",
    "simplicity": "Simplicity (plain words, short)",
    "analogy": "Analogy fit",
    "beats": "Beat clarity (each line adds understanding)",
}
JUDGE_MODEL = "claude-sonnet-4-6"
JUDGE_PRICE_CNY_PER_MILLION = (21.6, 108.0)  # the agent's price table for this model
RUBRIC_VERSION = "judge.v1"
SOURCE_CHARS = 2000

RUBRIC = """You grade explanations written by a study tool for graduate students. The student
selected a passage of a paper (or a table, an equation, a post) and the tool explained it with a
diagram and a voice. You get the selection's text and the explanation:

- `lesson` (may be absent): `hook`, the one-sentence intuition said first, and `analogy`;
- `title`, `summary` (the takeaway);
- `beats`, in the order they are drawn and spoken: each has a `label` (the words in the box), a
  `kind` (`source` = grounded in the selection, `added` = the tool's own example), `read` (the
  source words read aloud first), `say` (the spoken explanation that follows), `note` (a short
  handwritten note) and maybe `motion` (the visual action that plays: show, focus, flow,
  callout, transform, compare, count, trace).

The bar is a great teacher at a lightboard (3Blue1Brown, a good TA): intuition before detail,
one idea per beat, every sentence earning its place, plain words. Score each criterion from 1
to 5, using the whole scale:

intuition: does the explanation open with the core idea, in plain words, so the student gets
  the point before the details? Use the hook when there is one, else the first spoken line and
  the summary. 5: a crisp one-line "aha" (what it does and why); 3: correct but generic or a
  description of the text ("this paragraph describes..."); 1: no core idea, only restating.
correctness: is everything faithful to the selection: no invented facts, numbers or claims,
  notation read as the selection defines it, no wrong causal story? 5: fully faithful; 3: one
  loose or overstated point; 1: a real error.
simplicity: could a smart non-expert follow it? Plain words, short sentences, each jargon term
  defined the first time it is used, labels that are short concept names (not sentences).
  5: plain and short throughout; 3: mostly clear but dense or undefined jargon; 1: as hard as
  the source.
analogy: is there one everyday analogy (in the lesson, or an added beat or a spoken line), and
  does it map onto the mechanism without misleading? 5: apt and illuminating; 3: present but
  loose or generic; 1: none, or misleading.
beats: does each `say` add understanding beyond its `label` and its `read` (meaning, cause,
  consequence, what a symbol stands for), rather than repeating or paraphrasing them, and do the
  beats build in order to a takeaway? 5: every line adds something and the sequence builds;
  3: about half the lines restate; 1: the lines mostly restate the label or the source.

Return one JSON object and nothing else:
{"intuition": n, "correctness": n, "simplicity": n, "analogy": n, "beats": n,
 "comment": "<one sentence: the main strength or weakness>"}"""


Complete = Callable[[str, str], Awaitable[tuple[str, int, int]]]
"""(system, user) -> (reply text, tokens in, tokens out)."""


def _last(events: Sequence[Mapping[str, Any]], name: str) -> Mapping[str, Any] | None:
    found = [e["event"] for e in events if e.get("event", {}).get("event") == name]
    return found[-1] if found else None


def explanation(run: Mapping[str, Any]) -> dict[str, Any] | None:
    """The explanation as the student got it, from a run's recorded events; None without a
    final spec. The last script event replaces the earlier ones (its says are written)."""
    events = run.get("events", []) or []
    final = _last(events, "spec_final")
    if final is None or not final.get("spec"):
        return None
    spec = final["spec"]
    script = _last(events, "script") or {}
    segments = {s.get("element_id"): s for s in script.get("segments", []) or []}
    elements = {e.get("id"): e for e in spec.get("elements", []) or []}
    order = [s.get("element_id") for s in script.get("segments", []) or []] or list(elements)
    beats: list[dict[str, Any]] = []
    for element_id in order:
        element = elements.get(element_id)
        if element is None:
            continue
        segment = segments.get(element_id, {})
        beat: dict[str, Any] = {
            "id": element_id,
            "label": element.get("label", ""),
            "kind": element.get("kind", "source"),
            "read": segment.get("read", ""),
            "say": segment.get("say", ""),
            "note": segment.get("note", ""),
        }
        if segment.get("motion"):
            beat["motion"] = segment["motion"]
        beats.append(beat)
    result: dict[str, Any] = {
        "type": spec.get("type"),
        "title": spec.get("title", ""),
        "summary": spec.get("summary", ""),
        "beats": beats,
    }
    if script.get("lesson"):
        result = {"lesson": script["lesson"], **result}
    return result


def source_text(run: Mapping[str, Any]) -> str:
    final = _last(run.get("events", []) or [], "spec_final") or {}
    return str((final.get("source") or {}).get("text", ""))[:SOURCE_CHARS]


def judge_message(source: str, explained: Mapping[str, Any]) -> str:
    return (
        "Selection (the text the student selected):\n"
        + source
        + "\n\nExplanation:\n"
        + json.dumps(explained, ensure_ascii=False, indent=1)
    )


def parse_scores(text: str) -> dict[str, Any] | None:
    """The five 1-5 scores and the comment from the judge's reply; None if any is missing."""
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if match is None:
        return None
    try:
        raw = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    scores: dict[str, Any] = {}
    for criterion in CRITERIA:
        value = raw.get(criterion)
        if not isinstance(value, int | float) or not 1 <= value <= 5:
            return None
        scores[criterion] = round(value)
    scores["comment"] = str(raw.get("comment", ""))[:300]
    return scores


@dataclass
class Verdict:
    id: str
    scores: dict[str, Any] | None
    tokens_in: int = 0
    tokens_out: int = 0
    error: str | None = None

    @property
    def total(self) -> float | None:
        if self.scores is None:
            return None
        return float(sum(self.scores[c] for c in CRITERIA))


def opendev_complete(model: str = JUDGE_MODEL, timeout_s: float = 60.0) -> Complete:
    """A judge call through OpenDev's Messages API, at temperature 0."""
    base = read_env_value("OPENDEV_BASE_URL")
    key = read_env_value("OPENDEV_API_KEY")
    if not base or not key:
        raise RuntimeError("the judge needs OPENDEV_BASE_URL and OPENDEV_API_KEY")
    url = base.rstrip("/") + "/messages"
    headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}

    async def complete(system: str, user: str) -> tuple[str, int, int]:
        body = {
            "model": model,
            "max_tokens": 400,
            "temperature": 0,
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        async with httpx.AsyncClient(timeout=timeout_s) as http:
            response = await http.post(url, headers=headers, json=body)
        response.raise_for_status()
        data = response.json()
        text = "".join(b.get("text", "") for b in data.get("content") or [])
        usage = data.get("usage") or {}
        tokens_in = sum(
            int(usage.get(k) or 0)
            for k in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
        )
        return text, tokens_in, int(usage.get("output_tokens") or 0)

    return complete


async def judge_runs(
    runs: Sequence[Mapping[str, Any]], complete: Complete, concurrency: int = 3
) -> list[Verdict]:
    """One judge call per run that has an explanation; in run order."""
    limit = asyncio.Semaphore(concurrency)

    async def one(run: Mapping[str, Any]) -> Verdict | None:
        explained = explanation(run)
        if explained is None:
            return None
        async with limit:
            try:
                text, tokens_in, tokens_out = await complete(
                    RUBRIC, judge_message(source_text(run), explained)
                )
            except Exception as error:
                return Verdict(str(run["id"]), None, error=f"{type(error).__name__}: {error}")
        scores = parse_scores(text)
        problem = None if scores is not None else f"unparsed reply: {text[:120]}"
        return Verdict(str(run["id"]), scores, tokens_in, tokens_out, problem)

    found = await asyncio.gather(*(one(run) for run in runs))
    return [v for v in found if v is not None]


def summarize_verdicts(
    verdicts: Sequence[Verdict], runs: Sequence[Mapping[str, Any]], model: str = JUDGE_MODEL
) -> dict[str, Any]:
    """Means per criterion, the best and worst explanations (written out), and the cost."""
    scored = [v for v in verdicts if v.scores is not None]
    means: dict[str, float | None] = {
        c: (statistics.fmean(v.scores[c] for v in scored if v.scores) if scored else None)
        for c in CRITERIA
    }
    overall = [v.total / len(CRITERIA) for v in scored if v.total is not None]
    ranked = sorted(scored, key=lambda v: (v.total or 0, v.id))
    by_id = {str(r["id"]): r for r in runs}

    def example(verdict: Verdict) -> dict[str, Any]:
        return {
            "id": verdict.id,
            "scores": verdict.scores,
            "explanation": explanation(by_id[verdict.id]),
        }

    price_in, price_out = JUDGE_PRICE_CNY_PER_MILLION
    tokens_in = sum(v.tokens_in for v in verdicts)
    tokens_out = sum(v.tokens_out for v in verdicts)
    return {
        "model": model,
        "rubric": RUBRIC_VERSION,
        "n": len(scored),
        "failed": [{"id": v.id, "error": v.error} for v in verdicts if v.scores is None],
        "means": means,
        "overall": statistics.fmean(overall) if overall else None,
        "items": [{"id": v.id, "scores": v.scores} for v in verdicts],
        "best": [example(v) for v in reversed(ranked[-2:])],
        "worst": [example(v) for v in ranked[:2]],
        "calls": len(verdicts),
        "cost_cny": (tokens_in * price_in + tokens_out * price_out) / 1_000_000,
    }


def describe(explained: Mapping[str, Any] | None) -> list[str]:
    """An explanation written out for the report: hook, analogy, then each beat."""
    if not explained:
        return ["(no explanation)"]
    lines: list[str] = []
    lesson = explained.get("lesson") or {}
    if lesson:
        lines.append(f"- hook: {lesson.get('hook', '')}")
        if lesson.get("analogy"):
            lines.append(f"- analogy: {lesson['analogy']}")
    lines.append(f"- title: {explained.get('title', '')} ({explained.get('type')})")
    for beat in explained.get("beats", []):
        motion = beat.get("motion")
        cue = ""
        if motion:
            targets = ",".join(motion.get("targets", []))
            label = f' "{motion["label"]}"' if motion.get("label") else ""
            cue = f" [{motion.get('action')} {targets}{label}]"
        lines.append(f"- {beat['id']} **{beat['label']}**: {beat.get('say', '')}{cue}")
    lines.append(f"- takeaway: {explained.get('summary', '')}")
    return lines


def to_markdown(judge: Mapping[str, Any]) -> list[str]:
    out = [
        "",
        f"## Explanation quality (LLM judge: {judge['model']}, rubric {judge['rubric']})",
        "",
        "| Criterion | Mean (1-5) |",
        "|---|---|",
    ]
    for criterion in CRITERIA:
        value = judge["means"].get(criterion)
        out.append(f"| {CRITERION_NAMES[criterion]} | {'–' if value is None else f'{value:.2f}'} |")
    overall = judge.get("overall")
    out.append(f"| **Overall** | {'–' if overall is None else f'{overall:.2f}'} |")
    out += [
        "",
        f"{judge['n']} explanations judged ({len(judge['failed'])} failed), "
        f"{judge['calls']} judge calls, ¥{judge['cost_cny']:.4f}.",
    ]
    for title, key in (("Best", "best"), ("Worst", "worst")):
        for item in judge.get(key, []):
            scores = item["scores"] or {}
            marks = ", ".join(f"{c} {scores.get(c)}" for c in CRITERIA)
            out += ["", f"### {title}: {item['id']} ({marks})", ""]
            if scores.get("comment"):
                out += [f"Judge: {scores['comment']}", ""]
            out += describe(item["explanation"])
    return out
