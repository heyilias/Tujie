"""Text to speech over an OpenAI-style POST <base>/audio/speech: Qwen's qwen3-tts-flash through
OpenDev (OPENDEV_BASE_URL, OPENDEV_API_KEY), the backup voice.

It reports no word timings, so the marks are estimated from the words' lengths over the clip.
OpenDev answers with a streamed WAV (its sizes left at a placeholder; measured) even when it
labels it audio/mpeg, so the format is read from the bytes and a WAV is made whole.
"""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import Mapping

import httpx

from tujie_agent.adapters.voice.audio import estimated_words, mp3_duration_ms, whole_wav
from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.voice import SpeechClip

DEFAULT_VOICES: dict[Language, str] = {"en": "Cherry", "zh": "Cherry"}  # Cherry speaks both


class SpeechApiTts:
    """Satisfies TtsEngine. A clip whose first bytes take longer than `first_byte_s` fails."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str = "qwen3-tts-flash",
        voices: Mapping[Language, str] | None = None,
        first_byte_s: float = 8.0,
        total_s: float = 25.0,
        http: httpx.AsyncClient | None = None,
        engine: str = "qwen_opendev",
    ) -> None:
        self._url = base_url.rstrip("/") + "/audio/speech"
        self._api_key = api_key
        self._model = model
        self._voices = {**DEFAULT_VOICES, **(voices or {})}
        self._first_byte_s = first_byte_s
        self._total_s = total_s
        self._http = http
        self._engine = engine

    def _client(self) -> contextlib.AbstractAsyncContextManager[httpx.AsyncClient]:
        if self._http is not None:
            return contextlib.nullcontext(self._http)
        return httpx.AsyncClient()

    async def _fetch(self, text: str, language: Language) -> bytes:
        body = {"model": self._model, "input": text, "voice": self._voices[language]}
        headers = {"Authorization": f"Bearer {self._api_key}"}
        started = time.perf_counter()

        def left(limit: float) -> float:
            return max(limit - (time.perf_counter() - started), 0.001)

        async with self._client() as client:
            request = client.build_request(
                "POST", self._url, json=body, headers=headers, timeout=self._total_s
            )
            response = await asyncio.wait_for(
                client.send(request, stream=True), left(self._first_byte_s)
            )
            try:
                if response.status_code >= 400:
                    detail = (await response.aread())[:200].decode(errors="replace")
                    raise ModelUnavailableError(
                        f"{self._model}: HTTP {response.status_code} {detail}"
                    )
                chunks = response.aiter_bytes()
                audio = bytearray()
                while True:
                    limit = self._first_byte_s if not audio else self._total_s
                    try:
                        audio += await asyncio.wait_for(anext(chunks), left(limit))
                    except StopAsyncIteration:
                        return bytes(audio)
            finally:
                await response.aclose()

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        try:
            data = await self._fetch(text, language)
        except TimeoutError as error:
            raise ModelTimeoutError(
                f"{self._model}: too slow (first audio limit {self._first_byte_s:g} s)"
            ) from error
        except ModelUnavailableError:
            raise
        except httpx.TimeoutException as error:
            raise ModelTimeoutError(f"{self._model} timed out") from error
        except httpx.HTTPError as error:
            raise ModelUnavailableError(f"{self._model}: {error}") from error
        wav = whole_wav(data)
        if wav is not None:
            audio, duration, mime = wav[0], wav[1], "audio/wav"
        else:
            audio, duration, mime = data, mp3_duration_ms(data), "audio/mpeg"
        if not duration:
            raise ModelUnavailableError(f"{self._model} sent no playable audio")
        return SpeechClip(audio, mime, duration, estimated_words(text, duration), self._engine)
