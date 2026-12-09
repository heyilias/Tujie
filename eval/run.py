"""TuJie eval runner: sends every dataset crop to a running agent, as the app does, and writes
a report (eval/reports/<timestamp>-<label>.md and .json).

    python eval/run.py --label live-v1                      # run against http://127.0.0.1:8799
    python eval/run.py --url http://127.0.0.1:8765 --only para-pcr,eq-bayes
    python eval/run.py --compare eval/reports/A.json eval/reports/B.json
    python eval/run.py --rescore eval/reports/A.json        # re-score recorded events
    python eval/run.py --write-agent-config --port 8799     # eval/agent.eval.yaml
    python eval/run.py --label v3 --judge                   # + LLM judge of explanation quality
    python eval/run.py --rescore eval/reports/A.json --judge

Use the agent venv's Python (agent/.venv/Scripts/python). The token is TUJIE_TOKEN from the
environment or the repo-root .env. See eval/README.md.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from tujie_eval.agent_config import DEFAULT_PORT, write_eval_config
from tujie_eval.client import Run, health, read_token, run_all
from tujie_eval.dataset import DATASET_DIR, EVAL_DIR, load_dataset
from tujie_eval.judge import judge_runs, opendev_complete, summarize_verdicts
from tujie_eval.metrics import score_item
from tujie_eval.report import build_report, compare, to_markdown

REPORTS_DIR = EVAL_DIR / "reports"


def _git_commit() -> str | None:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=EVAL_DIR,
            capture_output=True,
            text=True,
            check=True,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() or None


def _write(report: dict[str, Any], out_dir: Path, stem: str) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    json_path, md_path = out_dir / f"{stem}.json", out_dir / f"{stem}.md"
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    md_path.write_text(to_markdown(report), encoding="utf-8")
    return json_path, md_path


def add_judge(report: dict[str, Any]) -> None:
    """Scores every explained item with the LLM judge (one model call each), into the report."""
    runs = report["runs"]
    print(f"judging {len(runs)} explanations...", flush=True)
    verdicts = asyncio.run(judge_runs(runs, opendev_complete()))
    report["judge"] = summarize_verdicts(verdicts, runs)


def _progress(labels_by_id: dict[str, Any], total: int) -> Any:
    finished = 0

    def show(record: Run) -> None:
        nonlocal finished
        finished += 1
        score = score_item(labels_by_id[record["id"]], record)
        drawn = score.final_type or "-"
        ms = score.latency("done")[0] or record.get("wall_ms") or 0
        flag = " FALLBACK" if score.fallback else ""
        print(
            f"[{finished:>3}/{total}] {record['id']:<28} {score.status:<7} "
            f"{score.routed or '-':>11} -> {drawn:<11} {ms:>7.0f} ms{flag}",
            flush=True,
        )

    return show


def run(args: argparse.Namespace) -> int:
    token = read_token()
    if not token:
        print("no token: set TUJIE_TOKEN in the environment or the repo-root .env", file=sys.stderr)
        return 2
    url = args.url.rstrip("/")
    try:
        agent = asyncio.run(health(url))
    except Exception as error:
        print(f"the agent at {url} does not answer /health: {error}", file=sys.stderr)
        return 2
    labels = load_dataset(args.dataset)
    total = len(labels)
    if args.only:
        wanted = {i.strip() for i in args.only.split(",") if i.strip()}
        unknown = wanted - {label.id for label in labels}
        if unknown:
            print(f"unknown item ids: {', '.join(sorted(unknown))}", file=sys.stderr)
            return 2
        labels = [label for label in labels if label.id in wanted]
    if args.kind:
        kinds = {k.strip() for k in args.kind.split(",")}
        labels = [label for label in labels if label.kind in kinds]
    if args.limit:
        labels = labels[: args.limit]
    language = None if args.language == "none" else args.language

    started = datetime.now()
    version = agent.get("version")
    print(f"{len(labels)} items -> {url} (agent {version}), concurrency {args.concurrency}")
    clock = time.perf_counter()
    runs = asyncio.run(
        run_all(
            url,
            token,
            labels,
            concurrency=args.concurrency,
            timeout_s=args.timeout,
            language=language,
            on_done=_progress({label.id: label for label in labels}, len(labels)),
            dataset_dir=args.dataset,
        )
    )
    manifest = (args.dataset / "manifest.json").read_bytes()
    meta = {
        "label": args.label,
        "note": args.note,
        "url": url,
        "agent": agent,
        "started": started.isoformat(timespec="seconds"),
        "duration_s": time.perf_counter() - clock,
        "concurrency": args.concurrency,
        "timeout_s": args.timeout,
        "language": language,
        "dataset_items": total,
        "dataset_sha256": hashlib.sha256(manifest).hexdigest()[:16],
        "eval_commit": _git_commit(),
    }
    report = build_report(labels, runs, meta)
    if args.judge:
        add_judge(report)
    stem = started.strftime("%Y%m%d-%H%M%S") + "-" + re.sub(r"[^\w.-]+", "_", args.label)
    json_path, md_path = _write(report, args.out, stem)
    print()
    print(to_markdown(report).split("## By content kind")[0].rstrip())
    if args.judge:
        print("## Explanation quality" + to_markdown(report).split("## Explanation quality")[1])
    print(f"\nreport: {md_path}\n        {json_path}")
    return 0


def rescore(path: Path, dataset: Path, out_dir: Path, judge: bool = False) -> int:
    old = json.loads(path.read_text(encoding="utf-8"))
    labels = load_dataset(dataset)
    report = build_report(labels, old["runs"], {**old["meta"], "rescored_from": path.name})
    if judge:
        add_judge(report)
    elif old.get("judge"):
        report["judge"] = old["judge"]
    suffix = "-judged" if judge else "-rescored"
    json_path, md_path = _write(report, out_dir, path.stem + suffix)
    print(f"report: {md_path}\n        {json_path}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run the TuJie eval against a running agent, or compare two runs."
    )
    parser.add_argument("--url", default=f"http://127.0.0.1:{DEFAULT_PORT}", help="agent base URL")
    parser.add_argument("--label", default="run", help="name of this run (prompt-v1, fixture...)")
    parser.add_argument("--note", default="", help="free text stored in the report")
    parser.add_argument("--concurrency", type=int, default=1, help="selections in flight at once")
    parser.add_argument("--timeout", type=float, default=90.0, help="seconds per selection")
    parser.add_argument(
        "--language",
        choices=["en", "zh", "none"],
        default="en",
        help="language_override sent with each selection (the app sends the user's choice)",
    )
    parser.add_argument("--only", help="comma-separated item ids")
    parser.add_argument("--kind", help="comma-separated content kinds (paragraph, table, ...)")
    parser.add_argument("--limit", type=int, help="first N items only")
    parser.add_argument("--dataset", type=Path, default=DATASET_DIR)
    parser.add_argument("--out", type=Path, default=REPORTS_DIR, help="report folder")
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("A.json", "B.json"))
    parser.add_argument("--rescore", type=Path, metavar="RUN.json")
    parser.add_argument(
        "--judge",
        action="store_true",
        help="also score explanation quality with an LLM judge (one model call per item)",
    )
    parser.add_argument("--write-agent-config", action="store_true")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="for --write-agent-config")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):  # a GBK console must not crash on "→" or "¥"
        sys.stdout.reconfigure(errors="replace")

    if args.write_agent_config:
        print(write_eval_config(args.port))
        return 0
    if args.compare:
        a, b = (json.loads(p.read_text(encoding="utf-8")) for p in args.compare)
        text = compare(a, b)
        print(text)
        args.out.mkdir(parents=True, exist_ok=True)
        out = args.out / f"compare-{args.compare[0].stem}-vs-{args.compare[1].stem}.md"
        out.write_text(text, encoding="utf-8")
        print(f"written to {out}")
        return 0
    if args.rescore:
        return rescore(args.rescore, args.dataset, args.out, judge=args.judge)
    if args.concurrency < 1:
        parser.error("--concurrency must be at least 1")
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
