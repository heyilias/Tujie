"""Alibaba Bailian (DashScope) voice adapters.

- CosyVoiceTts: text to speech over the DashScope duplex WebSocket (run-task, continue-task,
  finish-task). Asks for 16-bit mono PCM and wraps it in a WAV header, so the duration is exact.
- QwenAsr: speech to text with a Qwen ASR model over the OpenAI-compatible endpoint, which takes
  the recording as a base64 data URI (no file upload, no public URL).

Both need DASHSCOPE_API_KEY. Neither is exercised by the tests (they need the network); the
fakes in fake.py stand in for them.
"""

from __future__ import annotations

import base64
import json
import struct
import uuid
from typing import Any

import httpx
from websockets.asyncio.client import connect
from websockets.exceptions import WebSocketException

from tujie_agent.contracts import Language
from tujie_agent.language import detect_language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.voice import SpeechClip

WS_URL = "wss://dashscope.aliyuncs.com/api-ws/v1/inference"


def pcm_to_wav(pcm: bytes, sample_rate: int, channels: int = 1, bits: int = 16) -> bytes:
    block = channels * bits // 8
    header = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE"
    header += b"fmt " + struct.pack(
        "<IHHIIHH", 16, 1, channels, sample_rate, sample_rate * block, block, bits
    )
    return header + b"data" + struct.pack("<I", len(pcm)) + pcm


class CosyVoiceTts:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        voices: dict[Language, str],
        sample_rate: int = 22050,
        timeout_s: float = 10.0,
        url: str = WS_URL,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._voices = voices
        self._rate = sample_rate
        self._timeout = timeout_s
        self._url = url

    def _message(self, action: str, task_id: str, payload: dict[str, Any]) -> str:
        header = {"action": action, "task_id": task_id, "streaming": "duplex"}
        return json.dumps({"header": header, "payload": payload}, ensure_ascii=False)

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        task_id = uuid.uuid4().hex
        run = {
            "task_group": "audio",
            "task": "tts",
            "function": "SpeechSynthesizer",
            "model": self._model,
            "parameters": {
                "text_type": "PlainText",
                "voice": self._voices[language],
                "format": "pcm",
                "sample_rate": self._rate,
            },
            "input": {},
        }
        pcm = bytearray()
        try:
            async with connect(
                self._url,
                additional_headers={"Authorization": f"bearer {self._api_key}"},
                max_size=None,
                open_timeout=self._timeout,
            ) as ws:
                await ws.send(self._message("run-task", task_id, run))
                started = False
                while True:
                    frame = await _recv(ws, self._timeout)
                    if isinstance(frame, bytes):
                        pcm.extend(frame)
                        continue
                    event = json.loads(frame).get("header", {})
                    name = event.get("event")
                    if name == "task-started" and not started:
                        started = True
                        await ws.send(
                            self._message("continue-task", task_id, {"input": {"text": text}})
                        )
                        await ws.send(self._message("finish-task", task_id, {"input": {}}))
                    elif name == "task-finished":
                        break
                    elif name == "task-failed":
                        raise ModelUnavailableError(
                            f"CosyVoice: {event.get('error_code')} {event.get('error_message')}"
                        )
        except (OSError, WebSocketException) as error:
            raise ModelUnavailableError(f"CosyVoice: {error}") from error
        if not pcm:
            raise ModelUnavailableError("CosyVoice returned no audio")
        duration_ms = int(len(pcm) / (self._rate * 2) * 1000)
        return SpeechClip(pcm_to_wav(bytes(pcm), self._rate), "audio/wav", duration_ms)


async def _recv(ws: Any, timeout_s: float) -> str | bytes:
    import asyncio

    try:
        frame: str | bytes = await asyncio.wait_for(ws.recv(), timeout=timeout_s)
    except TimeoutError as error:
        raise ModelTimeoutError("CosyVoice took too long") from error
    return frame


class QwenAsr:
    def __init__(self, *, base_url: str, api_key: str, model: str, timeout_s: float = 15.0) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._model = model
        self._timeout = timeout_s

    async def transcribe(self, audio: bytes, mime_type: str) -> tuple[str, Language]:
        data_uri = f"data:{mime_type.split(';')[0]};base64,{base64.b64encode(audio).decode()}"
        payload = {
            "model": self._model,
            "messages": [
                {
                    "role": "user",
                    "content": [{"type": "input_audio", "input_audio": {"data": data_uri}}],
                }
            ],
            "stream": False,
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(
                    f"{self._base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    json=payload,
                )
        except httpx.TimeoutException as error:
            raise ModelTimeoutError(f"{self._model} timed out") from error
        except httpx.HTTPError as error:
            raise ModelUnavailableError(f"{self._model}: {error}") from error
        if response.status_code >= 400:
            raise ModelUnavailableError(
                f"{self._model}: HTTP {response.status_code} {response.text[:200]}"
            )
        text = str(response.json()["choices"][0]["message"].get("content") or "").strip()
        return text, detect_language(text)
