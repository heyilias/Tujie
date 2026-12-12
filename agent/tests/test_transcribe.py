import httpx
import pytest

from tujie_agent.adapters.voice import OpenAiTranscribe
from tujie_agent.pipeline.errors import ModelUnavailableError


async def test_the_recording_is_uploaded_and_its_text_returned(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = request.read()
        return httpx.Response(200, json={"text": "这个公式里的 d k 是什么意思？"})

    real = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw)
    )
    asr = OpenAiTranscribe(base_url="https://proxy/v1/", api_key="k", model="whisper-1")
    text, language = await asr.transcribe(b"OPUS", "audio/webm;codecs=opus")
    assert seen["url"] == "https://proxy/v1/audio/transcriptions"
    body = seen["body"]
    assert isinstance(body, bytes) and b'filename="question.webm"' in body and b"whisper-1" in body
    assert text.startswith("这个公式") and language == "zh"


async def test_an_overloaded_proxy_is_a_model_error(monkeypatch: pytest.MonkeyPatch) -> None:
    real = httpx.AsyncClient
    transport = httpx.MockTransport(lambda r: httpx.Response(429, json={"error": "overloaded"}))
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=transport, **kw))
    asr = OpenAiTranscribe(
        base_url="https://proxy", api_key="k", model="whisper-1", retry_delay_s=0
    )
    with pytest.raises(ModelUnavailableError):
        await asr.transcribe(b"x", "audio/webm")


async def test_a_busy_answer_is_asked_once_more(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[bytes] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.read())
        if len(calls) == 1:
            return httpx.Response(429, json={"error": "upstream overloaded"})
        return httpx.Response(200, json={"text": "What does attention mean?"})

    real = httpx.AsyncClient
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=transport, **kw))
    asr = OpenAiTranscribe(
        base_url="https://proxy", api_key="k", model="whisper-1", retry_delay_s=0
    )
    text, language = await asr.transcribe(b"RIFF", "audio/wav")
    assert len(calls) == 2 and b'filename="question.wav"' in calls[1]
    assert (text, language) == ("What does attention mean?", "en")
