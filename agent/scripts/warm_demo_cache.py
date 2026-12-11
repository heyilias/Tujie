"""Demo pre-cache: runs each demo crop through a running agent once, so that selecting the same
crop again during the demo is a spec-cache hit (the drawing in well under a second).

The agent must use its persistent storage (the default `storage.sqlite_path`), not the
in-memory one the eval uses, or the cache is gone when it restarts. Each crop costs one live
selection the first time. With --verify each crop is sent a second time and the script checks
that it was a cache hit (that costs only the narration, which is not cached).

Run from agent/, with the agent running (its token in TUJIE_TOKEN or the repo's .env):
    uv run python scripts/warm_demo_cache.py demo/*.png
    uv run python scripts/warm_demo_cache.py --language zh --verify ../eval/dataset/para-rag.png
    uv run python scripts/warm_demo_cache.py --fresh --verify demo/attention.png  # redraw one

The cache key is the selection's text as OCR reads it (plus, for a figure, the picture's
bytes), the type, the language and the level: warm the exact crops the demo will select. A
box dragged a few pixels wider can take in another word and miss the cache.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import struct
import sys
import time
from pathlib import Path
from typing import Any

import httpx
from websockets.asyncio.client import connect

REPO = Path(__file__).resolve().parents[2]
WS_MAX_BYTES = 32 * 1024 * 1024


def read_token(env_file: Path = REPO / ".env") -> str | None:
    """TUJIE_TOKEN from the environment, else that one line of the repo's .env."""
    token = os.environ.get("TUJIE_TOKEN", "").strip()
    if token or not env_file.is_file():
        return token or None
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition("=")
        if key.strip() == "TUJIE_TOKEN":
            return value.strip().strip("'\"") or None
    return None


def png_rect(image: bytes) -> list[int]:
    """[0, 0, width, height] from the PNG header: a crop's pixels are its screen pixels."""
    if image[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    width, height = struct.unpack(">II", image[16:24])
    return [0, 0, width, height]


async def explain(
    http: httpx.AsyncClient,
    url: str,
    token: str,
    image: bytes,
    language: str | None,
    fresh: bool = False,
) -> dict[str, Any]:
    """One selection to its `done` (or `error`): spec_final ms, cache hit, cost."""
    body = {
        "screen_rect": png_rect(image),
        "crop_png_base64": base64.b64encode(image).decode(),
        "language_override": language,
        "fresh": fresh,
    }
    started = time.perf_counter()
    response = await http.post(f"{url}/explain", json=body, headers={"X-TuJie-Token": token})
    response.raise_for_status()
    accepted = response.json()
    ws_url = url.replace("http", "ws", 1) + f"{accepted['stream_path']}?token={token}"
    result: dict[str, Any] = {"spec_final_ms": None, "cache_hit": False, "status": "?"}
    async with connect(ws_url, max_size=WS_MAX_BYTES, open_timeout=10) as ws:
        async for message in ws:
            event = json.loads(message)
            kind = event.get("event")
            if kind == "spec_final" and result["spec_final_ms"] is None:
                result["spec_final_ms"] = int((time.perf_counter() - started) * 1000)
                result["type"] = event["spec"]["type"]
            elif kind == "trace" and event.get("step") == "cache":
                result["cache_hit"] = "cache hit" in (event.get("note") or "")
            elif kind in ("done", "error"):
                result["status"] = kind
                result["cost_cny"] = event.get("total_cost_cny")
                if kind == "error":
                    result["error"] = event.get("code")
                break
    return result


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("crops", nargs="+", type=Path, help="PNG crops of the demo selections")
    parser.add_argument("--url", default="http://127.0.0.1:8765")
    parser.add_argument("--language", choices=["en", "zh"], default=None)
    parser.add_argument("--verify", action="store_true", help="send each crop again")
    parser.add_argument(
        "--fresh", action="store_true", help="draw again past the cache (replaces a bad drawing)"
    )
    parser.add_argument("--timeout", type=float, default=120.0)
    args = parser.parse_args()
    token = read_token()
    if not token:
        print("no TUJIE_TOKEN in the environment or .env", file=sys.stderr)
        return 2
    failed = 0
    async with httpx.AsyncClient(timeout=30) as http:
        for crop in args.crops:
            image = crop.read_bytes()
            passes = ("warm", "verify") if args.verify else ("warm",)
            for name in passes:
                try:
                    async with asyncio.timeout(args.timeout):
                        result = await explain(
                            http,
                            args.url,
                            token,
                            image,
                            args.language,
                            fresh=args.fresh and name == "warm",
                        )
                except (TimeoutError, httpx.HTTPError, OSError, ValueError) as error:
                    result = {"status": "error", "error": f"{type(error).__name__}: {error}"}
                ok = result["status"] == "done" and (name == "warm" or result["cache_hit"])
                failed += not ok
                print(f"{crop.name:<32} {name:<6} {'ok ' if ok else 'BAD'} {result}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
