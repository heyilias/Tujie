"""The voice as a fallback chain (config `voice.tts_chain`): each clip goes to the first engine
that answers in time (each engine enforces its own first-byte limit), then the next.

An engine that just failed is skipped for `cooldown_s`, so a voice that is down (no network for
Edge, an overloaded proxy) does not cost every clip its full first-byte wait. When all are
cooling down they are tried anyway, in order.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import replace

from tujie_agent.contracts import Language
from tujie_agent.pipeline.errors import ModelUnavailableError, TuJieError
from tujie_agent.ports.voice import SpeechClip, TtsEngine

log = logging.getLogger(__name__)


class TtsChain:
    """Satisfies TtsEngine. `links` are (name, engine) in order of preference."""

    def __init__(
        self,
        links: Sequence[tuple[str, TtsEngine]],
        cooldown_s: float = 30.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        if not links:
            raise ValueError("a voice chain needs at least one engine")
        self._links = list(links)
        self._cooldown_s = cooldown_s
        self._clock = clock
        self._down_until: dict[str, float] = {}

    @property
    def names(self) -> list[str]:
        return [name for name, _ in self._links]

    def warm(self) -> None:
        """Warms the engines that load something first (Kokoro's model); best effort."""
        for name, engine in self._links:
            warm = getattr(engine, "warm", None)
            if callable(warm):
                try:
                    warm()
                except Exception as error:  # a voice that cannot warm fails on its first clip
                    log.warning("voice %s did not warm: %s", name, error)

    def _order(self) -> list[tuple[str, TtsEngine]]:
        now = self._clock()
        up = [link for link in self._links if self._down_until.get(link[0], 0.0) <= now]
        return up or self._links

    async def synthesize(self, text: str, language: Language) -> SpeechClip:
        errors: list[str] = []
        for name, engine in self._order():
            try:
                clip = await engine.synthesize(text, language)
            except TuJieError as error:
                self._down_until[name] = self._clock() + self._cooldown_s
                errors.append(f"{name}: {error.code}")
                log.warning("voice %s failed (%s): %s", name, error.code, error)
                continue
            self._down_until.pop(name, None)
            return replace(clip, engine=name) if clip.engine != name else clip
        raise ModelUnavailableError("every voice failed: " + "; ".join(errors))
