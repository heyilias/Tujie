"""Speech to text over the OpenAI audio API (POST /audio/transcriptions, a multipart upload).

The backup for voice questions when there is no DashScope key: OpenDev serves whisper-1 with the
same key as the models (Dec 11: an English and a Chinese question read right in about 2 s).
"""

from __future__ import annotations

import httpx

from tujie_agent.contracts import Language
from tujie_agent.language import detect_language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError

EXTENSIONS = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mpeg": "mp3"}


class OpenAiTranscribe:
    def __init__(self, *, base_url: str, api_key: str, model: str, timeout_s: float = 15.0) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._model = model
        self._timeout = timeout_s

    async def transcribe(self, audio: bytes, mime_type: str) -> tuple[str, Language]:
        mime = mime_type.split(";")[0].strip() or "audio/webm"
        name = f"question.{EXTENSIONS.get(mime, 'webm')}"
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(
                    f"{self._base_url}/audio/transcriptions",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    data={"model": self._model},
                    files={"file": (name, audio, mime)},
                )
        except httpx.TimeoutException as error:
            raise ModelTimeoutError(f"{self._model} timed out") from error
        except httpx.HTTPError as error:
            raise ModelUnavailableError(f"{self._model}: {error}") from error
        if response.status_code >= 400:
            raise ModelUnavailableError(
                f"{self._model}: HTTP {response.status_code} {response.text[:200]}"
            )
        text = str(response.json().get("text") or "").strip()
        return text, detect_language(text)
