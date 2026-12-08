"""Phase 0 check: call every model in config.yaml once and print time, tokens and cost.

Run from agent/:  uv run python scripts/hello_models.py
Needs DASHSCOPE_API_KEY, OPENDEV_BASE_URL and OPENDEV_API_KEY in ../.env.
"""

from __future__ import annotations

import asyncio
import time

from tujie_agent.config import load_settings
from tujie_agent.container import real_client_factory
from tujie_agent.ports.models import Message

PROMPT = [Message(role="user", content="Reply with the single word: hello")]


async def main() -> None:
    settings = load_settings()
    factory = real_client_factory(settings)
    seen: set[tuple[str, str]] = set()
    for role, chain in settings.roles.items():
        for choice in chain:
            if (choice.provider, choice.model) in seen:
                continue
            seen.add((choice.provider, choice.model))
            label = f"{role:<9} {choice.provider}/{choice.model}"
            try:
                started = time.perf_counter()
                result = await factory(choice).complete(PROMPT, json_output=False, timeout_s=20)
                ms = int((time.perf_counter() - started) * 1000)
                print(
                    f"OK   {label}: {result.text.strip()[:20]!r} {ms} ms, "
                    f"{result.tokens_in}+{result.tokens_out} tokens"
                )
            except Exception as error:
                print(f"FAIL {label}: {error}")


if __name__ == "__main__":
    asyncio.run(main())
