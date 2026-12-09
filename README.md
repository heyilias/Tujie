# 图解 TuJie

**Select a part of a paper. TuJie explains it right there, on glass, in step with a voice.**

框选论文里看不懂的一段，图解就在原处的玻璃板上边画边讲。

> Entry for **浦客松 Pukesong 2026** (Agent track) · Status: in development

---

## Who it is for

Graduate students reading papers: the dense paragraph in the method section, the loss function, the results table, the figure, the code in the appendix. It works the same on blogs, documentation and social-media posts, in any app on your screen.

Translation tools fix the words and chat assistants answer with more text in another window. TuJie explains the thing *where you are reading it*, the way a good TA would at a whiteboard: intuition first, then the mechanism, then why it matters.

## What it does

1. Press `Ctrl+Shift+E` and drag a box around a paragraph, an equation, a table or some code.
2. A pane of glass settles over that region. The explanation draws itself on it stroke by stroke, in step with a voice, like the IBM Technology lightboard videos, while the words it is talking about glow through the glass.
3. Want more? A button on the board pops out the side panel with details, the glossary, the trace and typed or spoken follow-ups.

No chat window, no copy-paste, no leaving the page.

> **The glass board is in progress on `feat/glass-board`.** Today's build already draws on a click-through glass layer over the real page (underlines, word marks and handwritten notes, timed to the voice), and shows the diagram in the side panel next to the selection. Drawing the diagram itself on the board over the selection, and the board's pop-out button, are the work of this sprint.

## The grounding promise

Every box, label and arrow TuJie draws points to something in your selection: a quote, a table cell or a range of code lines. Hover it and that spot lights up on the page. A checking step rejects anything with no source in the selection and regenerates it, so TuJie doesn't make things up. Table values and code lines are read from the page, never rewritten by the model.

## Language

English by default. Explanations follow the language you ask in: ask "what does this term do?" and it answers in English, ask "这一项是什么意思？" and it answers in Chinese. Technical terms always stay in English, so you learn the vocabulary of your field. The first-run picker preselects English, with Chinese one click away, and the tray menu switches at any time.

## What it draws

TuJie identifies what you selected and picks the visual that fits:

| You select… | TuJie draws… |
|---|---|
| A process ("first… then…") | A step-by-step flow, revealed in step with the narration |
| An equation | A playground: a slider per variable and a live graph |
| A table | The table redrawn with the key cells highlighted and the trend explained |
| Code (Python, Java, C/C++) | A line-by-line walkthrough with example values at each step |
| An algorithm described in text | A step-through showing the state at each step |
| Related terms | A concept map |
| A history or sequence of events | A timeline |
| "X vs Y" | A side-by-side comparison |

Anything else gets a text card of the key points, still grounded in the selection. Figures and charts are in progress.

Every selection also adds its key terms to a glossary for that document (attention ↔ 注意力), which exports as Markdown notes. Follow-ups work on every drawing: *Example* adds a worked example (drawn dashed, so you can tell it apart from the page), and you can type or say a question ("simpler please", "why the square root?").

## How it works

```
Hotkey + selected region
        │
        ▼
 1. Capture   only the selected box; the selected text too, when the app allows a safe copy
 2. Read      split into text / formula / table / code, read locally;
              a vision model only for formulas that can't be read as text
 3. Route     a fast model picks the visual type
 4. Fill      the main model fills that visual's JSON spec, linking every part to its source
 5. Check     parts with no matching quote, cell or code line are rejected and regenerated
 6. Narrate   a script per element, spoken; the audio playhead is the one clock for the drawing
 7. Remember  new terms go into the document's glossary
```

The model never writes drawing code. It fills a structured spec (`contracts/`), and TuJie's own tested templates draw it, so drawings render reliably.

| Part | Tools |
|---|---|
| Desktop app | Electron + React + SVG: global hotkey, frozen-screen selection, click-through glass layer |
| Reading the page | Windows' built-in OCR, locally (~0.1 s); PaddleOCR with PP-DocLayout as an option |
| Models | Claude through OpenDev (an OpenAI-compatible endpoint); a one-key GLM set for testing |
| Voice | Windows' installed voices by default, with word timings; CosyVoice (Bailian) optional; Qwen ASR for push-to-talk |
| Memory | A local SQLite glossary and cache |

No GPU required.

## Privacy

- TuJie captures the screen **only when you press the hotkey**, and sends **only the box you select**.
- To read exact text it presses Ctrl+C in the app in front and then puts your clipboard back. It never does this in terminals, IDEs with a terminal pane, or remote-desktop and VM windows, where Ctrl+C would interrupt a program (the list is `clipboardProbe.skipProcesses` in `app/config.json`); there it reads the crop with OCR instead.
- The captured image is discarded after reading; only extracted text is cached, on your computer.

## Getting started (development)

You need Windows 10 or 11 and:

- **Node 22 LTS** (`.nvmrc`). With [nvm-windows](https://github.com/coreybutler/nvm-windows): `nvm install 22; nvm use 22`. Newer Node breaks Electron 33's installer: it exits without an error but leaves no `electron.exe`.
- **[uv](https://docs.astral.sh/uv/)**. You don't need to install Python: uv picks Python 3.12 from `agent/.python-version` and downloads it if needed.

```powershell
copy .env.example .env                 # set TUJIE_TOKEN (any long random string)
cd agent; uv sync --frozen; cd ..      # add --extra ocr only to use PaddleOCR instead of Windows OCR
cd app; npm ci; npm run doctor; cd ..  # doctor checks that the Electron binary really installed
```

If `npm run doctor` reports that `electron.exe` is missing, it prints the fix: switch to Node 22, then `node node_modules\electron\install.js` in `app/`. If the Electron download is slow, set `$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"` first (npm packages already come from npmmirror, see `app/.npmrc`).

If `uv sync` fails with an error about a Python "minor version link", give uv the interpreter's full path (`uv python list --only-installed` shows it):

```powershell
cd agent; uv sync --frozen --python $env:APPDATA\uv\python\cpython-3.12.15-windows-x86_64-none\python.exe
```

### Model keys

Live runs use Claude through **OpenDev**. Put its OpenAI-compatible base URL and your key in the repo-root `.env` (git-ignored; never commit it):

```
OPENDEV_BASE_URL=...   # from the OpenDev docs
OPENDEV_API_KEY=...
```

`models:` in `agent/config.yaml` picks which model set serves each role (or set `TUJIE_MODELS` for one run). The `glm` set is for testing with a single `ZHIPU_API_KEY`. `DASHSCOPE_API_KEY` (Bailian) is needed only for push-to-talk (Qwen ASR), CosyVoice and any Bailian model in the chosen set. With no keys at all, use the offline demos below.

### Run

Two terminals:

```powershell
cd agent; uv run python -m tujie_agent
```

```powershell
cd app; npm run dev
```

On first launch the panel asks for your language (English is preselected). Then press `Ctrl+Shift+E`, drag a box around some text, and TuJie explains it. TuJie keeps running in the tray; quit it from the tray menu. `npm run build` then `npm start` runs the built app instead of the dev server.

Without keys or network the agent still answers, with a text card of the selection's key points. Text on screen is read with Windows' built-in OCR, which needs the English (and, for Chinese pages, Chinese) OCR language (Settings → Time & language → Language & region). To use PaddleOCR instead, set `ocr.engine: paddle` in `agent/config.yaml` and run `uv sync --extra ocr`; it downloads its models on the first request and takes 8–15 s a selection on a CPU.

### Offline demos

- **Fixture pipeline (no model calls):** the agent replays the sample drawings in `contracts/fixtures`.

  ```powershell
  cd agent; $env:TUJIE_PIPELINE = "fixture"; uv run python -m tujie_agent
  ```

- **Demo mode (no agent, no network):** the tray menu's *Demo* submenu replays each recorded drawing in `contracts/fixtures/` with its source, including hover highlights. Items marked 🔊 are whole recorded live runs (`contracts/fixtures/recordings/<name>/`: `run.json`, `page.png`, `clips/`): the sample page opens in its own window and TuJie reads it aloud, lighting each word, writing its notes on the glass and building the diagram in step. To open straight into one, launch with `--demo=<name>` or set `TUJIE_DEMO`:

  ```powershell
  cd app; $env:TUJIE_DEMO = "recording:photosynthesis_en"; npm run dev    # or flow_attention.json
  ```

**Glossary notes:** the Glossary tab's *Export as Markdown* button saves the terms as a Markdown table.

### Live demo: pre-cache the selections

A live selection takes 10–20 s on OpenDev. Before a demo, run each crop you will select through the agent once, so that selecting it again is a cache hit and draws in under a second (the narration is still written live, but the voice starts with the source at once):

```powershell
cd agent; uv run python -m tujie_agent                                         # terminal 1
cd agent; uv run python scripts/warm_demo_cache.py --verify demo\*.png         # terminal 2
```

The crops are PNGs of exactly what you will drag a box around (for example the eval's `eval/dataset/*.png`); `--language zh` warms the Chinese answers, and `--verify` sends each crop a second time to check that it hits. The cache lives in `storage.sqlite_path` (`~/.tujie/memory.sqlite`), so it survives a restart of the agent. Its key is the selection's OCR text (and, for a figure, the picture itself), the visual type, the language and the level: a box dragged a little wider can take in another word and miss.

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

### Contracts and checks

`contracts/*.json` define every request, event and visual. After changing one, regenerate the Python and TypeScript types with the agent's Python and commit them:

```powershell
agent\.venv\Scripts\python scripts/codegen.py
```

Checks (the same ones CI runs):

```powershell
cd agent; uv run ruff check .; uv run ruff format --check .; uv run mypy; uv run lint-imports; uv run pytest -q
```

```powershell
cd app; npm run lint; npm run typecheck; npm test
```

## Team

Two computer science students from Nanjing:

- **Frontend:** the Electron app: selection overlay, glass, panel and the visual renderers.
- **Backend:** the Python agent: OCR, pipeline, models and voice.

## License

No license yet: all rights reserved.
