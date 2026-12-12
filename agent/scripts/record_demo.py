"""Records a live run as a demo recording, the offline backup the tray's Demo menu replays.

    cd agent; uv run python scripts/record_demo.py <crop.png> <name> [--language en|zh]

Sends the crop to the running agent (127.0.0.1:8765, or --url), keeps the run's events and
downloads its voice clips into contracts/fixtures/recordings/<name>/ (run.json, page.png,
clips/). The opening line is kept as text only: the demo replays element clips.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import io
import json
import shutil
import sys
import time
from pathlib import Path

import httpx
from PIL import Image
from websockets.asyncio.client import connect

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "eval"))
from tujie_eval.client import read_token  # noqa: E402

KEEP = {"routed", "hook", "spec_final", "script", "audio", "done"}


async def record(crop: Path, name: str, url: str, language: str | None) -> None:
    token = read_token()
    data = crop.read_bytes()
    width, height = Image.open(io.BytesIO(data)).size
    body: dict[str, object] = {
        "screen_rect": [0, 0, width, height],
        "crop_png_base64": base64.b64encode(data).decode(),
        "document_hint": f"record/{name}/{time.time()}",
        "fresh": True,
    }
    if language:
        body["language_override"] = language
    headers = {"X-TuJie-Token": token}
    async with httpx.AsyncClient(timeout=60) as http:
        accepted = (await http.post(f"{url}/explain", json=body, headers=headers)).json()
        events: list[dict[str, object]] = []
        ws_url = f"{url.replace('http', 'ws')}{accepted['stream_path']}?token={token}"
        async with connect(ws_url, max_size=2**26) as ws:
            async for message in ws:
                event = json.loads(message)
                if event["event"] == "error":
                    raise SystemExit(f"the run failed: {event.get('code')} {event.get('message')}")
                if event["event"] in KEEP:
                    events.append(event)
                if event["event"] == "done":
                    break
        out = ROOT / "contracts" / "fixtures" / "recordings" / name
        if out.exists():
            shutil.rmtree(out)
        (out / "clips").mkdir(parents=True)
        shutil.copyfile(crop, out / "page.png")
        scripts = [e for e in events if e["event"] == "script"]
        kept: list[dict[str, object]] = []
        clips = 0
        for event in events:
            if event["event"] == "script" and event is not scripts[-1]:
                continue  # each script event replaces the one before: keep the last
            if event["event"] == "hook":
                if "url" in event:
                    continue  # its spoken copy: the text was sent first
                kept.append(event)
                continue
            if event["event"] == "audio":
                audio = await http.get(f"{url}{event['url']}", params={"token": token})
                audio.raise_for_status()
                ext = "mp3" if audio.headers.get("content-type", "").endswith("mpeg") else "wav"
                path = f"clips/clip{clips}.{ext}"
                (out / path).write_bytes(audio.content)
                event = {**event, "url": path}
                clips += 1
            kept.append(event)
    run = {"width": width, "height": height, "events": kept}
    (out / "run.json").write_text(json.dumps(run, ensure_ascii=False, indent=1), encoding="utf-8")
    title = next((e["spec"]["title"] for e in kept if e["event"] == "spec_final"), "?")  # type: ignore[index]
    print(f"{name}: {title!r}, {clips} clips -> {out}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("crop", type=Path)
    parser.add_argument("name")
    parser.add_argument("--url", default="http://127.0.0.1:8765")
    parser.add_argument("--language", choices=["en", "zh"])
    args = parser.parse_args()
    asyncio.run(record(args.crop, args.name, args.url, args.language))


if __name__ == "__main__":
    main()
