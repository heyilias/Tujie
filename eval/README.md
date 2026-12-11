# TuJie eval

A fixed dataset, a reproducible runner and honest metrics: the numbers for the pitch, and the
way to tell whether prompt v2 is better than v1.

- `dataset/`: 53 labelled crops (PNG + JSON label each), aimed at graduate students: paper
  paragraphs (processes, mechanisms, comparisons, history, definitions), equations, results
  tables, code, charts and social-media posts, in English and Chinese. They are rendered from
  text in `tujie_eval/items.py` with Pillow and Windows fonts (`build_dataset.py`), so they are
  deterministic and contain nothing downloaded. Numbers in tables and charts are synthetic.
- `run.py`: sends every crop to a running agent exactly as the app does (POST `/explain` with
  `crop_png_base64` and `screen_rect`, then WebSocket `/stream/{id}?token=...` until `done` or
  `error`), records every event with its arrival time, and writes
  `reports/<timestamp>-<label>.md` and `.json` (git-ignored).

All commands run from the repo root with the agent's venv, which needs the `eval` group:

```powershell
cd agent; uv sync --frozen --all-groups; cd ..
```

## Running it

The eval starts its own agent on port 8799 so it never touches the app's agent on 8765. Its
config is `agent/config.yaml` with another port and in-memory storage (no cache hits from earlier
runs, nothing written to `~/.tujie`).

```powershell
# 1. the eval agent config (eval/agent.eval.yaml, git-ignored)
agent\.venv\Scripts\python eval\run.py --write-agent-config --port 8799

# 2. in a second terminal: the agent, live, with the keys from the repo-root .env
cd agent
$env:TUJIE_CONFIG = "..\eval\agent.eval.yaml"; $env:TUJIE_MODELS = "production"
uv run python -m tujie_agent            # TUJIE_TOKEN comes from .env

# 3. the run (TUJIE_TOKEN is read from the environment or the repo-root .env)
agent\.venv\Scripts\python eval\run.py --label prompt-v1
```

Offline, no keys: start the agent with `$env:TUJIE_PIPELINE = "fixture"` (fixture specs, no
model), or on `live` with no keys (every model is unavailable, so every answer is the text-card
fallback). Both check the runner, not the product.

Comparing two runs (prompt v1 vs v2, model A vs B), and re-scoring an old run after a metric
changed (no agent needed):

```powershell
agent\.venv\Scripts\python eval\run.py --compare eval\reports\<v1>.json eval\reports\<v2>.json
agent\.venv\Scripts\python eval\run.py --rescore eval\reports\<run>.json
```

Options: `--url`, `--concurrency` (default 1: latency is only representative one selection at
a time), `--timeout` (s per selection, default 90), `--language en|zh|none` (the
`language_override` the app sends; default `en`), `--only id,id`, `--kind table,code`,
`--limit N`, `--note "..."`.

### Explanation quality: the LLM judge (`--judge`)

Opt-in, because it costs one model call per explained item (about ¥0.08 each): add `--judge`
to a run, or judge a recorded run with `--rescore eval\reports\<run>.json --judge`. Each
explanation is rebuilt from the events (the final spec and the last `script` event: lesson,
labels, read / say / note and motion per element) and scored 1-5 against the selection's text
by `claude-sonnet-4-6` over OpenDev (OPENDEV_BASE_URL, OPENDEV_API_KEY), at temperature 0, on
a fixed rubric (`tujie_eval/judge.py`, `RUBRIC_VERSION`):

| Criterion | Question |
|---|---|
| intuition | Does the opening (the hook, else the first line and the summary) give the core idea in plain words? |
| correctness | Is it faithful to the selection: no invented facts, notation read right? |
| simplicity | Plain words, short sentences, jargon defined, labels that are concept names? |
| analogy | Is there an everyday analogy, and does it map onto the mechanism without misleading? |
| beats | Does each spoken line add understanding beyond its label and source words, building to a takeaway? |

The report shows the mean per criterion and the two best and two worst explanations written
out; `--compare` shows both runs' means when both were judged.

Note: Windows OCR fails when two selections are read at once ("Another RecognizeAsync operation
is already running"), so `--concurrency 2+` produces internal errors until the agent serialises
its OCR calls.

## Metrics

Every metric is derived from the recorded events, with its denominator shown (`num/den`).

| Metric | Meaning |
|---|---|
| Routing accuracy, exact | `routed.visual_type` equals the label's `expected_visual`. |
| Routing accuracy, acceptable | `routed.visual_type` is `expected_visual` or one of `acceptable_visuals`. |
| Drawn visual type acceptable | The type in `spec_final` (after any fallback) is acceptable. |
| First-try grounding pass | The model's first spec passed the deterministic checker (every anchor found in the selection, body valid) with no repair, trim or fallback. From the `check` / `repair` traces. Not counted when no model spec was checked (error, cache hit, fallback before `check`). |
| Anchors grounded on first try | Anchors found / anchors checked, from the `check` note "N of M anchors not found". |
| Repaired by the model | The `repair` step made a successful model call. |
| Text-card fallback | The answer is the no-model text card (trace note "... showing a text card", or the card's own title and summary). |
| Tables / code read as such | For tables and code: ingest produced a `table` / `code` region; for a table, a `figure` region counts too (the table tour, see below). A miss limits routing, since a visual type accepts only some region kinds. |
| Key-term coverage | Share of the label's key-term groups (synonyms, any one counts) named in the explanation's own words: title, summary, element labels and `term_en`, glossary, body strings and the narration (`say`, `note`). Anchors and the source words read aloud are left out, and a fallback card counts 0: quoting the source is not explaining it. A term matches at the start of a word, so stems like `normaliz` match. "Drawn answers only" leaves the fallbacks out. |
| OCR character accuracy | 1 − CER between `spec_final.source.text` and the label's `source_text` (the exact text drawn), whitespace ignored, NFKC. Mean per item and micro (all edits / all characters). Only for crops whose Source came from OCR; charts and posts with charts are not scored (their labels have no reading order). |
| Latency p50 / p95 | Per milestone: `routed`, first `spec_partial`, `spec_final`, first `audio`, `done`. The server's `done.timings` when the agent sends them ("server"), else arrival at the client, in ms after the POST ("client"); `done` falls back to `done.total_ms`. Linear-interpolated percentiles over the items that reached the milestone. |
| Cost per selection | `done.total_cost_cny`: mean, median, max (CNY, from the agent's price table). |

The report also has a table by content kind, the routing confusion (expected → routed) and every
item with a problem and why.

## The dataset

`dataset/<id>.json` holds `id`, `image`, `kind` (paragraph, equation, table, code, chart,
social), `topic`, `expected_visual`, `acceptable_visuals`, `language`, `key_terms`,
`source_text`, `ocr_scored`, `screen_rect` and `notes`. To change it, edit
`tujie_eval/items.py`, then:

```powershell
agent\.venv\Scripts\python eval\build_dataset.py          # re-render
agent\.venv\Scripts\python eval\build_dataset.py --check  # exit 1 if the files are stale
```

Tables and charts drawn as `figure` are intended, not routing mistakes. With
`features.table_tour` (on in `agent/config.yaml`), ingest makes a table screenshot a `figure`
region on purpose (`tables_as_figures` / `_table_picture` in
`agent/src/tujie_agent/pipeline/steps/ingest.py`): OCR mangles a table's maths and drops cells,
so the filler tours the table picture (labels and callouts on it) and reads the cells from the
image. Charts are figure regions too, and a figure region is routed straight to the `figure`
tour. So `figure` is in `acceptable_visuals` for the table and chart items (and the post whose
picture is a chart), while `expected_visual` keeps the type for the text route (`table` for
pasted table text). The ingest metric accepts a `figure` region for a table for the same reason.

## Checks

```powershell
cd eval
..\agent\.venv\Scripts\ruff check .; ..\agent\.venv\Scripts\ruff format --check .
..\agent\.venv\Scripts\mypy
..\agent\.venv\Scripts\python -m pytest -q
```

The tests cover the metric functions, the dataset's consistency, the report and comparison, and
the runner end to end against an in-process agent on the fixture profile.
