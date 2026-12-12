"""Speech to text over the OpenAI audio API (POST /audio/transcriptions, a multipart upload).

The backup for voice questions when there is no DashScope key: OpenDev serves whisper-1 with the
same key as the models (Dec 11: an English and a Chinese question read right in about 2 s).
Dec 12: it refused the app's webm/opus upload with "429 upstream overloaded" 4 of 4 times while
the same question as WAV read right 9 of 9, so the app sends 16 kHz WAV. WAV sees an odd 429 too,
so a busy answer (429, 5xx) is asked once more before giving up.
"""

from __future__ import annotations

import asyncio

import httpx

from tujie_agent.contracts import Language
from tujie_agent.language import detect_language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError

RETRY_STATUS = {429, 500, 502, 503, 504}

EXTENSIONS = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mpeg": "mp3"}


class OpenAiTranscribe:
    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        timeout_s: float = 15.0,
        retry_delay_s: float = 0.5,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._model = model
        self._timeout = timeout_s
        self._retry_delay = retry_delay_s

    async def transcribe(self, audio: bytes, mime_type: str) -> tuple[str, Language]:
        mime = mime_type.split(";")[0].strip() or "audio/webm"
        name = f"question.{EXTENSIONS.get(mime, 'webm')}"
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                for attempt in range(2):
                    response = await client.post(
                        f"{self._base_url}/audio/transcriptions",
                        headers={"Authorization": f"Bearer {self._api_key}"},
                        data={"model": self._model},
                        files={"file": (name, audio, mime)},
                    )
                    if response.status_code not in RETRY_STATUS or attempt == 1:
                        break
                    await asyncio.sleep(self._retry_delay)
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
