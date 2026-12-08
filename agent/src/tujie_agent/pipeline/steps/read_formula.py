from __future__ import annotations

import base64

from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError, OcrEmptyError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.ports.models import Message
from tujie_agent.readers import compose_text, source_id


def clean_latex(reply: str) -> str:
    text = reply.strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text.split("\n", 1)[1] if "\n" in text else text
    for left, right in (("$$", "$$"), ("\\[", "\\]"), ("$", "$")):
        if text.startswith(left) and text.endswith(right) and len(text) > len(left) + len(right):
            text = text[len(left) : -len(right)]
            break
    return text.strip()


class ReadFormulaStep:
    """Only for formula regions that the clipboard and OCR could not read cleanly: the vision
    model reads the crop into LaTeX, which then becomes the region's text."""

    name = "read_formula"

    def __init__(self, gateway: ModelGateway, prompts: PromptLibrary, max_chars: int) -> None:
        self._gateway = gateway
        self._prompts = prompts
        self._max_chars = max_chars

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        source = ctx.source
        if source is None or not ctx.crops:
            return
        changed = False
        for region in source.regions:
            crop = ctx.crops.get(region.id)
            if crop is None:
                continue
            messages = [
                Message(role="system", content=self._prompts.text("formula_reader.v1.md")),
                Message(
                    role="user",
                    content="Read this formula.",
                    image_png_base64=base64.b64encode(crop).decode(),
                ),
            ]
            try:
                completion = await self._gateway.complete("vision", messages, json_output=False)
            except (ModelTimeoutError, ModelUnavailableError) as error:
                # Keep the OCR reading; the formula is still explained, just less exactly.
                ctx.notes.append(f"{region.id}: vision unavailable ({error.code}), kept OCR text")
                continue
            ctx.record(completion)
            latex = clean_latex(completion.text)
            if latex:
                region.latex = latex
                region.text = latex
                changed = True
        ctx.crops.clear()  # images are dropped as soon as they are read
        if changed:
            source.text = compose_text(source.regions, self._max_chars)
            source.source_id = source_id(source.text, source.regions, ctx.request.crop_png_base64)
        if not source.text.strip() and not any(r.kind == "figure" for r in source.regions):
            raise OcrEmptyError("no text found in the selection")
