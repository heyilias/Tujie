"""Talks to a running agent exactly as the app does: POST /explain with the crop, then reads
WS /stream/{request_id}?token=... until `done` or `error`, timing every event on arrival."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import time
from collections.abc import Awaitable, Callable, Sequence
from pathlib import Path
from typing import Any

import httpx
from websockets.asyncio.client import connect

from tujie_eval.dataset import DATASET_DIR, Label

TERMINAL = {"done", "error"}
REPO_DIR = Path(__file__).resolve().parents[2]
WS_MAX_BYTES = 32 * 1024 * 1024  # spec_final carries the Source with every OCR word box

Run = dict[str, Any]


def read_env_value(name: str, env_file: Path = REPO_DIR / ".env") -> str | None:
    """`name` from the environment, else from the repo-root .env (only that one line is read;
    nothing else in the file is used or kept)."""
    value = os.environ.get(name, "").strip()
    if value:
        return value
    if not env_file.is_file():
        return None
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, _, found = line.partition("=")
        if key.strip() == name:
            return found.strip().strip("'\"") or None
    return None


def read_token(env_file: Path = REPO_DIR / ".env") -> str | None:
    """TUJIE_TOKEN from the environment, else from the repo-root .env."""
    return read_env_value("TUJIE_TOKEN", env_file)


def explain_body(label: Label, image: bytes, language: str | None) -> dict[str, Any]:
    """The app's request body for a dragged box (no clipboard text: the crop is OCR'd)."""
    return {
        "screen_rect": label.screen_rect,
        "crop_png_base64": base64.b64encode(image).decode(),
        "document_hint": f"tujie-eval/{label.id}",  # one document per item: no shared glossary
        "language_override": language,
    }


async def run_item(
    http: httpx.AsyncClient,
    base_url: str,
    token: str,
    label: Label,
    *,
    language: str | None,
    timeout_s: float,
    dataset_dir: Path = DATASET_DIR,
) -> Run:
    """One selection, start to terminal event. Never raises: failures are in the record."""
    body = explain_body(label, (dataset_dir / label.image).read_bytes(), language)
    record: Run = {
        "id": label.id,
        "status": "failed",
        "request_id": None,
        "error": None,
        "started_at": time.time(),
        "events": [],
    }
    start = time.perf_counter()

    def elapsed() -> float:
        return round((time.perf_counter() - start) * 1000, 1)

    try:
        async with asyncio.timeout(timeout_s):
            response = await http.post(
                f"{base_url}/explain",
                json=body,
                headers={"X-TuJie-Token": token},
            )
            record["post_ms"] = elapsed()
            if response.status_code != 200:
                record["error"] = (
                    f"POST /explain answered {response.status_code}: {response.text[:200]}"
                )
                return record
            accepted = response.json()
            record["request_id"] = accepted["request_id"]
            ws_url = base_url.replace("http", "ws", 1) + f"{accepted['stream_path']}?token={token}"
            async with connect(ws_url, max_size=WS_MAX_BYTES, open_timeout=10) as ws:
                async for message in ws:
                    event = json.loads(message)
                    record["events"].append({"t_ms": elapsed(), "event": event})
                    if event.get("event") in TERMINAL:
                        record["status"] = str(event["event"])
                        break
                else:
                    record["error"] = "the stream closed before done or error"
    except TimeoutError:
        record["status"] = "timeout"
        record["error"] = f"no done or error within {timeout_s:g} s"
    except (httpx.HTTPError, OSError, ValueError) as error:
        record["error"] = f"{type(error).__name__}: {error}"
    except Exception as error:  # a websockets protocol error, for instance: keep going
        record["error"] = f"{type(error).__name__}: {error}"
    record["wall_ms"] = elapsed()
    return record


async def health(base_url: str) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=5) as http:
        response = await http.get(f"{base_url}/health")
        response.raise_for_status()
        result: dict[str, Any] = response.json()
        return result


async def run_all(
    base_url: str,
    token: str,
    labels: Sequence[Label],
    *,
    concurrency: int,
    timeout_s: float,
    language: str | None,
    on_done: Callable[[Run], Awaitable[None] | None] | None = None,
    dataset_dir: Path = DATASET_DIR,
) -> list[Run]:
    """Every item, at most `concurrency` at a time; results in dataset order."""
    limit = asyncio.Semaphore(concurrency)
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as http:

        async def one(label: Label) -> Run:
            async with limit:
                record = await run_item(
                    http,
                    base_url,
                    token,
                    label,
                    language=language,
                    timeout_s=timeout_s,
                    dataset_dir=dataset_dir,
                )
            if on_done is not None:
                result = on_done(record)
                if result is not None:
                    await result
            return record

        return list(await asyncio.gather(*(one(label) for label in labels)))
