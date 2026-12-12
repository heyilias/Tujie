"""HTTP + WebSocket routes. No business logic here: it all lives in the pipeline.

Auth: every route but /health needs the token, in the `X-TuJie-Token` header, or in `?token=`
where the caller cannot set headers (the WebSocket and <audio> elements).
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import (
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Query,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)

from tujie_agent import __version__
from tujie_agent.api.hub import TERMINAL, RequestHub
from tujie_agent.container import Container
from tujie_agent.contracts import (
    PROTOCOL_VERSION,
    ExplainAccepted,
    ExplainRequest,
    FollowupRequest,
    GlossaryResponse,
    HealthResponse,
    VoiceRequest,
    VoiceResult,
)
from tujie_agent.pipeline.errors import ConfigError, ModelTimeoutError, ModelUnavailableError
from tujie_agent.runtime_models import (
    ModelRuntime,
    RuntimeModels,
    RuntimeStatus,
    RuntimeTest,
    check_runtime,
)

UNPROCESSABLE = 422  # Starlette renamed the constant; the number is stable


def create_app(container: Container, token: str) -> FastAPI:
    warming: set[asyncio.Task[dict[str, str]]] = set()

    def warm_in_background() -> None:
        """Opens the model connections without delaying anything (never fails)."""
        task = asyncio.create_task(container.warm())
        warming.add(task)
        task.add_done_callback(warming.discard)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        warm_in_background()  # the first request then skips DNS + TCP + TLS to each provider
        yield
        for task in list(warming):
            task.cancel()
        await container.aclose()

    app = FastAPI(title="TuJie agent", version=__version__, lifespan=lifespan)
    hub = RequestHub(container)
    features = container.settings.features

    def valid(candidate: str) -> bool:
        return secrets.compare_digest(candidate.encode(), token.encode())

    def require_token(x_tujie_token: str = Header(default="")) -> None:
        if not valid(x_tujie_token):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "bad or missing X-TuJie-Token")

    def require_query_token(
        token_param: str = Query(default="", alias="token"),
        x_tujie_token: str = Header(default=""),
    ) -> None:
        if not (valid(token_param) or valid(x_tujie_token)):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "bad or missing token")

    def accepted(request_id: str) -> ExplainAccepted:
        return ExplainAccepted(request_id=request_id, stream_path=f"/stream/{request_id}")

    @app.get("/health", response_model=HealthResponse)
    async def health() -> HealthResponse:
        return HealthResponse(status="ok", version=__version__, protocol_version=PROTOCOL_VERSION)

    @app.post("/warm", status_code=202, dependencies=[Depends(require_token)])
    async def warm() -> Response:
        """The app calls it when the hotkey is pressed: while the user drags a box, the model
        connections (idle ones are closed after a while) are opened again."""
        warm_in_background()
        return Response(status_code=202)

    @app.post("/explain", response_model=ExplainAccepted, dependencies=[Depends(require_token)])
    async def explain(request: ExplainRequest) -> ExplainAccepted:
        return accepted(hub.start(request))

    @app.post("/followup", response_model=ExplainAccepted, dependencies=[Depends(require_token)])
    async def followup(request: FollowupRequest) -> ExplainAccepted:
        if request.kind == "example" and not features.example_button:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "the Example button is turned off")
        if request.kind == "question" and not (request.question or "").strip():
            raise HTTPException(UNPROCESSABLE, "kind=question needs question")
        if request.kind == "language" and request.language is None:
            raise HTTPException(UNPROCESSABLE, "kind=language needs language")
        request_id = hub.start_followup(request)
        if request_id is None:
            # 409, not 404: the app reads 404 as "this agent has no /followup".
            raise HTTPException(status.HTTP_409_CONFLICT, "unknown or expired request_id")
        return accepted(request_id)

    @app.post("/voice", response_model=VoiceResult, dependencies=[Depends(require_token)])
    async def voice(request: VoiceRequest) -> VoiceResult:
        if container.asr is None:
            raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, "voice input is not available")
        try:
            audio = base64.b64decode(request.audio_base64, validate=True)
        except (binascii.Error, ValueError) as error:
            raise HTTPException(UNPROCESSABLE, "bad audio_base64") from error
        if not audio:
            raise HTTPException(UNPROCESSABLE, "empty audio")
        try:
            text, language = await container.asr.transcribe(audio, request.mime_type)
        except ModelTimeoutError as error:
            raise HTTPException(status.HTTP_504_GATEWAY_TIMEOUT, error.message) from error
        except ModelUnavailableError as error:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, error.message) from error
        return VoiceResult(text=text, language=language)

    # The user's model choice from the app's Settings (their own API key, a local model, or
    # config.yaml's default). config.yaml's models are taken here, before anything is changed.
    runtime = RuntimeModels(container.gateway)

    @app.put("/runtime/models", response_model=RuntimeStatus, dependencies=[Depends(require_token)])
    async def set_models(request: ModelRuntime) -> RuntimeStatus:
        try:
            runtime.apply(request)
        except ConfigError as error:
            raise HTTPException(UNPROCESSABLE, error.message) from error
        return runtime.status()

    @app.get("/runtime/models", response_model=RuntimeStatus, dependencies=[Depends(require_token)])
    async def get_models() -> RuntimeStatus:
        return runtime.status()

    @app.post(
        "/runtime/models/test", response_model=RuntimeTest, dependencies=[Depends(require_token)]
    )
    async def check_models(request: ModelRuntime) -> RuntimeTest:
        """Checks an address, key and model before the user saves them (changes nothing)."""
        return await check_runtime(request)

    @app.get(
        "/document/{document_id}/glossary",
        response_model=GlossaryResponse,
        dependencies=[Depends(require_token)],
    )
    async def glossary(document_id: str) -> GlossaryResponse:
        if not features.glossary:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "the glossary is turned off")
        return GlossaryResponse(
            document_id=document_id, entries=container.glossary.list(document_id)
        )

    @app.get("/audio/{audio_id}", dependencies=[Depends(require_query_token)])
    async def audio(audio_id: str) -> Response:
        clip = container.audio.get(audio_id)
        if clip is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown audio")
        data, mime_type = clip
        return Response(content=data, media_type=mime_type, headers={"Cache-Control": "no-store"})

    @app.websocket("/stream/{request_id}")
    async def stream(websocket: WebSocket, request_id: str) -> None:
        if not valid(websocket.query_params.get("token", "")):
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        if not hub.has(request_id):
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="unknown request")
            return
        await websocket.accept()
        try:
            while True:
                event = await hub.next_event(request_id)
                await websocket.send_text(event.model_dump_json())
                if event.event in TERMINAL:
                    break
        except WebSocketDisconnect:
            return
        await websocket.close()

    return app
