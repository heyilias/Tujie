# syntax=docker/dockerfile:1
# The TuJie agent in a Linux container, with a pinned Python, so it runs the same on every machine.
# Build from the repo root (it needs contracts/ too):  docker compose build   (see docker-compose.yml)
#
# Windows OCR and Windows voices do not exist on Linux, so the container uses
# TUJIE_OCR_ENGINE (none or paddle) and TUJIE_TTS_ENGINE (bailian or none) instead.
# For the fastest demo, run the agent natively on Windows (README: Getting started).

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS base

# EXTRAS="--extra ocr" adds PaddleOCR (a much bigger image; models download on the first request).
ARG EXTRAS=""
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1

# PaddleOCR needs OpenCV's system libraries; the base install does not.
RUN if [ -n "$EXTRAS" ]; then \
      apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
      && rm -rf /var/lib/apt/lists/*; \
    fi

WORKDIR /app/agent

# Dependencies first, in their own layer: editing the code does not reinstall them.
COPY agent/pyproject.toml agent/uv.lock agent/.python-version ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-install-project --no-dev $EXTRAS

COPY contracts /app/contracts
COPY agent /app/agent
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev $EXTRAS

ENV PATH="/app/agent/.venv/bin:$PATH" \
    TUJIE_HOST=0.0.0.0 \
    TUJIE_OCR_ENGINE=none \
    TUJIE_TTS_ENGINE=bailian


# The same checks CI runs: docker compose run --rm test
FROM base AS test
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen $EXTRAS
CMD ["sh", "-c", "ruff check . && ruff format --check . && mypy && lint-imports && pytest -q"]


FROM base AS runtime
EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/health')"
CMD ["python", "-m", "tujie_agent"]
