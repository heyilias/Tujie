"""What a model can take in. Images go only to models marked `vision: true` in config.yaml.

`TextOnlyClient` wraps a model that cannot see: every image is taken out of the request before
it leaves, and a line tells the model that it works from the text alone. So a fallback chain can
mix vision and text models, and the same request (with the selection's picture) is sent down it.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import replace

from tujie_agent.ports.models import Completion, Message, ModelClient, StreamItem

NO_IMAGE_NOTE = (
    "\n\n(No image is attached for you: work from the text above only, and do not use box anchors.)"
)


def without_images(messages: list[Message]) -> list[Message]:
    """The messages with every image removed; a message that had one says so."""
    return [
        replace(m, content=m.content + NO_IMAGE_NOTE, image_png_base64=None)
        if m.image_png_base64 is not None
        else m
        for m in messages
    ]


class TextOnlyClient:
    """A model that cannot see images: requests reach it without them."""

    def __init__(self, inner: ModelClient) -> None:
        self._inner = inner

    @property
    def model(self) -> str:
        return self._inner.model

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        return await self._inner.complete(
            without_images(messages), json_output=json_output, timeout_s=timeout_s
        )

    def stream(self, messages: list[Message], *, timeout_s: float) -> AsyncIterator[StreamItem]:
        return self._inner.stream(without_images(messages), timeout_s=timeout_s)


def with_capabilities(client: ModelClient, *, vision: bool) -> ModelClient:
    """The client as config describes it: unchanged if it sees images, else text only."""
    return client if vision else TextOnlyClient(client)
