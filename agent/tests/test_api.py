from __future__ import annotations

import base64
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from tests.conftest import FIXTURES, offline_container
from tujie_agent.adapters.voice import FakeAsr
from tujie_agent.api import create_app
from tujie_agent.config import Settings
from tujie_agent.container import Adapters, Container
from tujie_agent.contracts import GlossaryEntry, GlossaryResponse, SpecFinalEvent, VoiceResult

TOKEN = "test-token"
AUTH = {"X-TuJie-Token": TOKEN}
PASSAGE = json.loads(
    (FIXTURES / "sources" / "attention_paragraph.json").read_text(encoding="utf-8")
)["text"]


def _container(settings: Settings, asr: FakeAsr | None = None) -> Container:
    return offline_container(settings, adapters=Adapters(asr=asr))[0]


def _client(settings: Settings, container: Container | None = None) -> TestClient:
    return TestClient(create_app(container or _container(settings), TOKEN))


def _stream(client: TestClient, stream_path: str) -> list[dict[str, Any]]:
    events = []
    with client.websocket_connect(f"{stream_path}?token={TOKEN}") as ws:
        while True:
            event = json.loads(ws.receive_text())
            events.append(event)
            if event["event"] in ("done", "error"):
                return events


def _explain(client: TestClient, **body: Any) -> tuple[str, list[dict[str, Any]]]:
    accepted = client.post(
        "/explain",
        headers=AUTH,
        json={"screen_rect": [0, 0, 1, 1], "clipboard_text": PASSAGE, **body},
    ).json()
    return accepted["request_id"], _stream(client, accepted["stream_path"])


def _spec_final(events: list[dict[str, Any]]) -> SpecFinalEvent:
    [final] = [e for e in events if e["event"] == "spec_final"]
    return SpecFinalEvent.model_validate(final)


def _names(events: list[dict[str, Any]]) -> list[str]:
    return [e["event"] for e in events if e["event"] != "trace"]


def test_health(settings: Settings) -> None:
    response = _client(settings).get("/health")
    assert response.status_code == 200
    assert response.json()["protocol_version"] == 1


def test_explain_requires_token(settings: Settings) -> None:
    response = _client(settings).post("/explain", json={"screen_rect": [0, 0, 1, 1]})
    assert response.status_code == 401


def test_explain_streams_events_to_done(settings: Settings) -> None:
    with _client(settings) as client:
        _, events = _explain(client)
    assert _names(events) == ["routed", "spec_final", "script", "done"]


def test_spec_final_always_carries_the_source(settings: Settings) -> None:
    with _client(settings) as client:
        _, events = _explain(client, document_hint="paper.pdf")
    source = _spec_final(events).source
    assert source is not None
    assert source.text == PASSAGE


# --- /followup ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "example"},
        {"kind": "question", "question": "Why softmax?"},
        {"kind": "language", "language": "en"},
    ],
)
def test_followup_streams_like_explain_and_reuses_the_source(
    settings: Settings, body: dict[str, Any]
) -> None:
    with _client(settings) as client:
        original_id, original_events = _explain(client)
        response = client.post("/followup", headers=AUTH, json={"request_id": original_id, **body})
        assert response.status_code == 200
        accepted = response.json()
        assert accepted["request_id"] != original_id
        assert accepted["stream_path"] == f"/stream/{accepted['request_id']}"
        events = _stream(client, accepted["stream_path"])

    assert _names(events) == ["routed", "spec_final", "script", "done"]
    original_source = _spec_final(original_events).source
    source = _spec_final(events).source
    assert source is not None and original_source is not None
    assert source.source_id == original_source.source_id
    assert source.document_id == original_source.document_id
    assert source.question == body.get("question")


def test_followup_requires_token(settings: Settings) -> None:
    response = _client(settings).post("/followup", json={"request_id": "x", "kind": "example"})
    assert response.status_code == 401


def test_followup_on_unknown_request_is_a_conflict_not_a_404(settings: Settings) -> None:
    # The app reads 404 as "this agent has no /followup", so an unknown id must not use it.
    with _client(settings) as client:
        response = client.post(
            "/followup", headers=AUTH, json={"request_id": "nope", "kind": "example"}
        )
    assert response.status_code == 409


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "question"},
        {"kind": "question", "question": "  "},
        {"kind": "language"},
        {"kind": "translate"},
    ],
)
def test_followup_rejects_incomplete_bodies(settings: Settings, body: dict[str, Any]) -> None:
    with _client(settings) as client:
        original_id, _ = _explain(client)
        response = client.post("/followup", headers=AUTH, json={"request_id": original_id, **body})
    assert response.status_code == 422


def test_followup_example_is_404_when_the_feature_is_off(settings: Settings) -> None:
    off = settings.model_copy(
        update={"features": settings.features.model_copy(update={"example_button": False})}
    )
    with _client(off) as client:
        original_id, _ = _explain(client)
        response = client.post(
            "/followup", headers=AUTH, json={"request_id": original_id, "kind": "example"}
        )
    assert response.status_code == 404


# --- /voice ------------------------------------------------------------------------------------


def _voice_body(audio: bytes = b"\x1aE\xdf\xa3 fake webm") -> dict[str, str]:
    return {"audio_base64": base64.b64encode(audio).decode(), "mime_type": "audio/webm;codecs=opus"}


def test_voice_transcribes_through_the_asr_port(settings: Settings) -> None:
    asr = FakeAsr(text="为什么用 softmax?", language="zh")
    client = _client(settings, _container(settings, asr=asr))
    response = client.post("/voice", headers=AUTH, json=_voice_body(b"abc"))
    assert response.status_code == 200
    assert VoiceResult.model_validate(response.json()) == VoiceResult(
        text="为什么用 softmax?", language="zh"
    )
    assert asr.calls == [(b"abc", "audio/webm;codecs=opus")]


def test_voice_requires_token(settings: Settings) -> None:
    client = _client(settings, _container(settings, asr=FakeAsr()))
    assert client.post("/voice", json=_voice_body()).status_code == 401


def test_voice_rejects_bad_audio(settings: Settings) -> None:
    client = _client(settings, _container(settings, asr=FakeAsr()))
    bad = {"audio_base64": "not base64!!", "mime_type": "audio/webm"}
    assert client.post("/voice", headers=AUTH, json=bad).status_code == 422
    empty = {"audio_base64": "", "mime_type": "audio/webm"}
    assert client.post("/voice", headers=AUTH, json=empty).status_code == 422


def test_voice_is_not_implemented_without_an_asr_or_when_turned_off(settings: Settings) -> None:
    # 501 makes the app show "not supported yet" instead of an error.
    assert _client(settings).post("/voice", headers=AUTH, json=_voice_body()).status_code == 501
    off = settings.model_copy(
        update={"features": settings.features.model_copy(update={"voice_input": False})}
    )
    client = _client(off, _container(off, asr=FakeAsr()))
    assert client.post("/voice", headers=AUTH, json=_voice_body()).status_code == 501


# --- /document/{id}/glossary -------------------------------------------------------------------


def test_glossary_holds_the_terms_of_published_specs(settings: Settings) -> None:
    with _client(settings) as client:
        _, events = _explain(client, document_hint="paper.pdf")
        final = _spec_final(events)
        assert final.source is not None and final.spec.glossary
        document_id = final.source.document_id
        response = client.get(f"/document/{document_id}/glossary", headers=AUTH)
    assert response.status_code == 200
    glossary = GlossaryResponse.model_validate(response.json())
    assert glossary.document_id == document_id
    assert {e.en for e in glossary.entries} == {e.en for e in final.spec.glossary}


def test_glossary_reads_the_storage_port(settings: Settings) -> None:
    container = _container(settings)
    container.glossary.add("doc1", [GlossaryEntry(en="attention", zh="注意力")])
    client = _client(settings, container)
    response = client.get("/document/doc1/glossary", headers=AUTH)
    assert response.json()["entries"][0]["en"] == "attention"
    empty = client.get("/document/other/glossary", headers=AUTH).json()
    assert empty == {"document_id": "other", "entries": []}


def test_glossary_requires_token_and_is_404_when_turned_off(settings: Settings) -> None:
    assert _client(settings).get("/document/doc1/glossary").status_code == 401
    off = settings.model_copy(
        update={"features": settings.features.model_copy(update={"glossary": False})}
    )
    assert _client(off).get("/document/doc1/glossary", headers=AUTH).status_code == 404


# --- /audio/{id} -------------------------------------------------------------------------------


def test_audio_is_served_with_the_query_token(settings: Settings) -> None:
    container = _container(settings)
    audio_id = container.audio.put(b"ID3 fake mp3", "audio/mpeg")
    client = _client(settings, container)

    response = client.get(f"/audio/{audio_id}?token={TOKEN}")
    assert response.status_code == 200
    assert response.content == b"ID3 fake mp3"
    assert response.headers["content-type"] == "audio/mpeg"

    assert client.get(f"/audio/{audio_id}").status_code == 401
    assert client.get(f"/audio/{audio_id}?token=wrong").status_code == 401
    assert client.get(f"/audio/missing?token={TOKEN}").status_code == 404


# --- live pipeline through the API ------------------------------------------------------------


def test_live_followup_sends_the_previous_spec_to_the_filler(live_settings: Settings) -> None:
    spec = (FIXTURES / "specs" / "flow_attention.json").read_text(encoding="utf-8")
    route = json.dumps({"visual_type": "flow", "main_region": "r1"})
    filler = live_settings.roles["filler"][0].model
    router = live_settings.roles["router"][0].model
    container, clients = offline_container(live_settings, {router: [route], filler: [spec, spec]})
    with TestClient(create_app(container, TOKEN)) as client:
        original_id, events = _explain(client)
        assert _spec_final(events).spec.type == "flow"
        accepted = client.post(
            "/followup", headers=AUTH, json={"request_id": original_id, "kind": "example"}
        ).json()
        events = _stream(client, accepted["stream_path"])
    assert _names(events)[-3:] == ["spec_final", "script", "done"]
    payload = json.loads(clients[filler].calls[1][-1].content)
    assert payload["previous_spec"]["type"] == "flow"
    assert "instruction" in payload


def test_voice_reports_a_failing_recogniser_as_a_gateway_error(settings: Settings) -> None:
    from tujie_agent.pipeline.errors import ModelUnavailableError

    class DownAsr(FakeAsr):
        async def transcribe(self, audio: bytes, mime_type: str) -> tuple[str, Any]:
            raise ModelUnavailableError("asr down")

    client = _client(settings, _container(settings, asr=DownAsr()))
    assert client.post("/voice", headers=AUTH, json=_voice_body()).status_code == 502
