# 图解 TuJie

**Select anything on your screen. TuJie draws the explanation.**

框选屏幕上任何看不懂的内容，图解把它画给你看、讲给你听。

> Entry for **浦客松 Pukesong 2026** (Agent track) · Status: in development

---

## The problem

Chinese university students read English textbooks, lecture slides and papers every day. They face two barriers at once: the language and the concept. Translation tools fix the words, and chat assistants answer in more text, but a dense paragraph or formula is still hard to *see*.

## What TuJie does

1. Press `Ctrl+Shift+E` and drag a box around a paragraph, formula, table or piece of code.
2. TuJie draws the concept right next to it: a flow, a formula you can play with, a concept map.
3. It explains by voice, in Chinese or English.
4. Hover any part of the drawing and the sentence it came from lights up on screen.

No chat window, no copy-paste, no leaving the page you're reading.

## Features

### Visual-first explanations

TuJie identifies what you selected and picks the visual that fits it:

| You select… | TuJie draws… |
|---|---|
| A process ("first… then…") | A step-by-step flow, animated in sync with the narration |
| A formula | A playground: a slider per variable and a live graph |
| A table | The table redrawn with the key cells highlighted and the trend explained |
| Code (Python, Java, C/C++) | A line-by-line walkthrough showing example variable values at each step |
| An algorithm described in text | A step-through showing the state at each step |
| A list of related terms | A concept map |
| A history or sequence of events | A timeline |
| "X vs Y" | A side-by-side comparison card |

### Every part traced to the source

Each box, label and arrow in a drawing is linked to where it came from: a phrase, a table cell or a range of code lines. Hovering it highlights that spot on screen. A checking step rejects anything with no source in the selection, so TuJie doesn't make things up. Table values and code lines are read directly from the page, never rewritten by the AI.

### Your language, with voice

- Explanations in **Chinese or English**, spoken aloud. You pick the default language on first launch.
- Ask by typing, or press `Ctrl+Shift+Space`, speak, and press it again to send.
- TuJie answers in the language you ask in ("explain this paragraph" → English, "解释一下这段" → Chinese), and a manual switch overrides it.
- English technical terms stay visible in both modes (attention 注意力), so you learn the vocabulary you'll be tested on.

### A glossary for each document

Every selection adds its key terms to a bilingual glossary for that document (attention ↔ 注意力). The glossary can be exported as notes.

### Follow-ups on every drawing

- **举个例子 / Example:** adds a concrete worked example, drawn dashed so you can tell it apart from the page.
- **Ask anything:** type or say a follow-up question ("simpler please", "why the square root?") and TuJie redraws its answer.

## How it works

```
Hotkey + selected region
        │
        ▼
 1. Capture   only the selected box, nothing else on screen
 2. Read      split into text / formula / table / code; all read locally,
              a vision model only for formulas that can't be read as text
 3. Plan      a small model decides which visual type fits
 4. Fill      a stronger model fills that visual's JSON spec, linking every part to its source
 5. Check     parts with no matching phrase, cell or code line are rejected and regenerated
 6. Draw      tested templates render the spec; synced voice narration plays
 7. Remember  new terms are added to the document's glossary
```

The model never writes drawing code directly. It fills a structured spec, and TuJie's own templates draw it, so drawings render reliably.

### Cost control

- Text, tables and code are read locally at no cost.
- A small, cheap model handles routing; the stronger model is called once per selection.
- Results are cached, so the same text never costs twice.
- The cost of each query is shown on screen.

## Privacy

- TuJie captures the screen **only when you press the hotkey**, and **only the box you select**.
- The captured image is discarded after reading; nothing is stored on a server.
- It never connects to school systems or collects personal data.

## Tech stack (planned)

| Part | Tools |
|---|---|
| Desktop overlay | Electron: transparent always-on-top window, global hotkey |
| Text, tables and layout | Windows' built-in OCR, running locally (~0.1 s); PaddleOCR with PP-DocLayout as an option |
| Code | Clipboard or local OCR; Pygments to detect the language |
| Formulas | sympy; Qwen-VL via API only when needed |
| Explanations (main model) | Claude Sonnet 5.5 |
| Planning and narration (fast model) | Qwen turbo |
| Drawing | React + SVG templates; graph layout for flows and maps; a plotting library for formulas; animation for step-throughs |
| Voice | CosyVoice (Chinese and English) |
| Voice input | Qwen ASR (qwen3-asr-flash, Bailian), push-to-talk |
| Memory | Local SQLite glossary per document |

No GPU required.

## Scope for the hackathon

- Windows; PDFs and web pages
- Paragraphs, formulas, tables and code (figures and charts come later)
- Chinese and English
- Eight visual types, each tested on real samples

## Getting started (development)

Needs Python 3.11+ with [uv](https://docs.astral.sh/uv/), Node 22+ and npm, on Windows.

```powershell
copy .env.example .env          # then fill in TUJIE_TOKEN and the API keys
cd agent; uv sync; cd ..              # add --extra ocr only to use PaddleOCR instead of Windows OCR
cd app; npm install; cd ..
python scripts/codegen.py       # contracts/ → Python + TypeScript types
```

Run the two processes in two terminals:

```powershell
cd agent; uv run python -m tujie_agent
```

```powershell
cd app; npm run dev
```

On first launch the panel asks for your language. Then press `Ctrl+Shift+E`, drag a box around some text, and the panel shows the drawing. TuJie keeps running in the tray; quit it from the tray menu.

The agent runs the `live` pipeline (models, OCR, voice) from `agent/config.yaml`. Without keys or network it still answers, with a text card of the selection's key points. To demo fully offline, run it on the fixture pipeline, which replays the sample drawings in `contracts/fixtures`:

```powershell
cd agent; $env:TUJIE_PIPELINE = "fixture"; uv run python -m tujie_agent
```

Text on screen is read with Windows' built-in OCR, which needs the Chinese and English OCR languages (Settings → Time & language → Language & region). To use PaddleOCR instead, set `ocr.engine: paddle` in `agent/config.yaml` and run `uv sync --extra ocr`; it downloads its models on the first request and takes 8–15 s a selection on a CPU.

`npm run build` then `npm start` runs the built app instead of the dev server.

**Demo mode (no agent, no network):** the tray menu's *Demo* submenu replays each recorded drawing in `contracts/fixtures/` with its source, including hover highlights. To open straight into one, launch with `--demo=flow_attention.json` (or set `TUJIE_DEMO`). Items marked 🔊 are whole recorded live runs (`contracts/fixtures/recordings/<name>/`: `run.json`, `page.png`, `clips/`): the sample page opens in its own window and TuJie reads it aloud, lighting each word, writing its notes on the glass and building the diagram in step, all offline. Launch with `--demo=recording:photosynthesis_en` for the presenter shortcut.

**Glossary notes:** the Glossary tab's *Export as Markdown* button saves the terms as a Markdown table.

### Running the agent in Docker

To avoid Python version problems, run the agent in Docker (Docker Desktop with WSL 2). Only the Python agent goes in the container. The Electron app still runs on Windows and connects to `http://127.0.0.1:8765` as usual.

```powershell
copy .env.example .env          # TUJIE_TOKEN and the API keys, as above
docker compose up --build       # the agent, on 127.0.0.1:8765
```

```powershell
cd app; npm run dev
```

Run the agent's checks (ruff, mypy, import rules, pytest) in the same pinned Python 3.12:

```powershell
docker compose run --rm test
```

Windows OCR and the Windows voices don't exist in a Linux container, so the container uses other engines. Set these in `.env`:

| Setting | Default in Docker | Options |
|---|---|---|
| `TUJIE_OCR_ENGINE` | `none` (clipboard text only) | `paddle`: also set `TUJIE_DOCKER_EXTRAS=--extra ocr` and rebuild (a much bigger image, 8–15 s a selection) |
| `TUJIE_TTS_ENGINE` | `bailian` (CosyVoice, needs `DASHSCOPE_API_KEY`) | `none`: silent |

For the fastest live demo, run the agent natively on Windows (`uv` picks Python 3.12 from `agent/.python-version`). The glossary and cache are kept in the `tujie-data` Docker volume.

### Windows build

```powershell
cd app; npm run dist
```

This writes `app/dist/TuJie-0.1.0-portable.exe` (one file, nothing to install) and `app/dist/TuJie-Setup-0.1.0.exe` (installer). Both bundle the icon, `config.json` and the demo fixtures. Put a `.env` containing `TUJIE_TOKEN` next to the exe you run; the packaged app reads it from there.

Downloads go through the npmmirror mirrors by default (`scripts/dist.mjs`). If the build fails with `cannot execute ... exit status 2` while unpacking `winCodeSign`, the archive's two macOS symlinks need a privilege Windows lacks. Unpack it once by hand, ignoring those two errors:

```powershell
$c = "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign\winCodeSign-2.6.0"
curl.exe -L -o winCodeSign-2.6.0.7z https://cdn.npmmirror.com/binaries/electron-builder-binaries/winCodeSign-2.6.0/winCodeSign-2.6.0.7z
app\node_modules\7zip-bin\win\x64\7za.exe x -y "-o$c" winCodeSign-2.6.0.7z
```

Checks (the same ones CI runs):

```powershell
cd agent; uv run ruff check .; uv run mypy; uv run lint-imports; uv run pytest
```

```powershell
cd app; npm run lint; npm run typecheck; npm test
```

## Team

Two computer science students from Nanjing:

- **Frontend:** the Electron app: selection overlay, panel and the eight visual renderers.
- **Backend:** the Python agent: OCR, pipeline, models and voice.

## License

No license yet: all rights reserved.
