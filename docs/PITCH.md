# 图解 TuJie: the pitch kit

## In one sentence

**Select any part of a paper (a paragraph, a formula, a table, a figure) and TuJie explains it
right there on the page, with a drawing that animates in step with a voice.**

框选论文里看不懂的部分，图解就在原处边画边讲。

## The problem (say it in 10 seconds)

Students read papers full of dense paragraphs, formulas and tables. Translation tools only fix the
words; ChatGPT answers with more text in another window, after copy-paste, and it can make
things up. Nobody explains it *where you are reading it*, the way a teacher at a whiteboard would.

## What makes TuJie different

1. **In place.** No chat window, no copy-paste: one hotkey, drag a box, the explanation appears
   beside it and points at the exact words, cells and blocks on the page.
2. **Visual and spoken.** It picks the right drawing for what you selected (a flow, a formula
   playground with sliders, a highlighted table, a figure tour) and animates it in step with a
   voice.
3. **Grounded, so it doesn't make things up.** Every box and label must point to something that is
   really in the selection. A checking step rejects anything it can't find and repairs it.
4. **Works in any app.** PDF reader, browser, Word: it reads the screen, not the file.

## Architecture (one picture)

```
 ┌──────────── Desktop app (Electron + React) ───────────┐
 │ Ctrl+Shift+E → drag a box → screenshot of that box only│
 │ Board: glass layer on the page (boxes, notes, card)    │
 │ Panel: details, glossary, trace · Command bar: voice,  │
 │ language, ask a question by voice                      │
 └───────────────▲─────────────────────────┬──────────────┘
                 │ live events (WebSocket)  │ crop (HTTP)
 ┌───────────────┴─────────────────────────▼──────────────┐
 │ Agent (Python, FastAPI, local on 127.0.0.1)            │
 │  1 Read     Windows OCR, local, ~0.1 s; split into     │
 │             text / formula / table / code / figure     │
 │  2 Route    choose the visual (flow, formula, table…)  │
 │  3 Fill     LLM fills a JSON spec, every part linked   │
 │             to a quote, a table cell or a box          │
 │  4 Check    is every part really in the selection?     │
 │             boxes snapped to the figure's blocks       │
 │  5 Repair   if not: tell the model exactly what failed │
 │  6 Script   what to say for each part, with motions    │
 │  7 Voice    Edge neural voice → Kokoro (local) →       │
 │             Windows voice, as a fallback chain         │
 │  8 Remember glossary + cache in local SQLite           │
 └────────────────────────────────────────────────────────┘
          LLM: GPT-4.1 via OpenDev, with Claude and Gemini as backups
```

**Key design choice:** the model never writes drawing code. It fills a structured spec
(`contracts/`), and TuJie's own tested templates draw it, so the drawing always renders.

## Stack

| Part | What we use |
|---|---|
| Desktop app | Electron, React, TypeScript, SVG animation |
| Agent | Python 3.12, FastAPI, WebSocket streaming, Pydantic contracts |
| Reading the screen | Windows built-in OCR (local, fast), own table and figure readers |
| AI models | GPT-4.1 (main), Claude and Gemini as fallbacks, through OpenDev (OpenAI-compatible) |
| Voice out | Edge neural voices, Kokoro (runs locally, offline), Windows voices |
| Voice in | Qwen ASR (push-to-talk questions) |
| Memory | Local SQLite: glossary per document, answer cache |
| Quality | 392 agent tests + 362 app tests, type-checked, linted |

Languages: English and Chinese (technical terms stay in English). No GPU needed.

## Why it is an *agent* (Agent track)

It is not one prompt. For each selection it **perceives** (OCR, layout, what kind of content),
**decides** (which visual fits), **acts** (fills the drawing, writes the narration), **checks its
own work** against the source, **repairs** with a precise error report when the check fails, falls
back gracefully (another model, another voice engine, a simpler card) and **remembers** (glossary,
cache). The user can then steer it by voice: "simpler please", "give an example".

## Likely jury questions (short answers)

**How do you stop it from hallucinating?**
Every drawn part must point to a quote, a table cell or a region of the selection. A checker looks
each one up in the OCR text; anything not found is rejected and the model is told exactly what
failed. Table values and code lines are copied from the page, never rewritten by the model.

**How fast is it?**
A new selection takes about 15–40 s with today's AI service; the drawing streams in as it is
written and the voice starts early. A selection seen before is cached: under a second.

**How is this different from ChatGPT / a PDF chat tool?**
No copy-paste, no other window. It explains *in place*, points at the exact spot on the page,
draws instead of writing walls of text, and checks itself against the source.

**Does it work offline / what about privacy?**
It only captures when you press the hotkey, and only the box you drag. OCR and the Kokoro voice
run locally; only the selected text/crop goes to the AI model. The image is discarded after reading;
the cache stays on your computer.

**Which apps does it work in?**
Any app on Windows: it reads the screen. PDF readers, browsers, Word, slides, even images of a
paper.

**What if the OCR misreads a formula?**
The model also sees the picture of the selection. Parts it can't find in garbled formula OCR are
still drawn in the card, just not pointed at on the page, instead of failing.

**What does it cost to run?**
One model call (sometimes a repair call) per new selection, and nothing for a cached one. The voice can
be free and local (Kokoro / Windows).

**What was the hardest part?**
Grounding: making every box land on the right place. Tables with two-row headers and figures
where the OCR reads labels inside drawn blocks needed their own readers (figure boxes went from
23/97 to 90/97 on target in our replay tests).

**Mac / Linux?**
Windows first (Windows OCR, tray, hotkey). The agent is plain Python, so other platforms need a
different OCR and capture layer.

**What's next?**
Faster answers (a smaller model for drafts), more visual types (charts), a classroom mode for teachers,
mobile.

**Who is it for / business?**
Students and researchers reading papers first; then anyone reading dense technical text
(engineers reading docs, professionals reading reports). Free tier with local voice, paid tier
for faster models.

## Presentation plan

### Before you go on stage (night before + 30 min before)

- Run `TuJie` from the desktop shortcut (or `Start-TuJie.cmd`). Open the paper at the stage zoom.
- Do each of the four demo selections once so they are cached (see `DEMO-RUNSHEET.md`).
- Check the sound output on the room's speakers. Close other apps; turn on Do Not Disturb.
- Have the offline backup ready: tray → Demo → the 🔊 items.

### Running order (if you have about 3 minutes in total; the demo is 2 minutes)

| Time | What | Who / how |
|---|---|---|
| 0:00–0:30 | **The video**: problem → the "select and it explains" moment | Play it full screen, no talking over it |
| 0:30–0:45 | One line: "TuJie: select anything in a paper, it explains it in place." | Speaker |
| 0:45–2:30 | **Live demo** (the main part), three selections: Figure 1 → the Encoder paragraph → Equation 1 | One person drives, one speaks |
| 2:30–2:50 | The architecture picture + "it checks itself against the source" | One slide |
| 2:50–3:00 | Close: "Read any paper like a teacher is next to you." + invite them to try | Speaker |

If the total slot is only 2 minutes: skip the slide, play the video for the first 30 s, then
go straight to the demo and finish with the one-line close.

### What the demo should show (and what to say)

1. **Figure 1**: "Here's the Transformer diagram. One hotkey, one box…" Let the spotlight tour
   and the voice run for 10 s. Point out that the notes point at the real blocks.
2. **Encoder paragraph**: "Dense text becomes a flow." Let 2–3 steps animate.
3. **Equation 1**: "Formulas are read the way you'd say them, and you can play with the sliders."
   Move one slider.
4. If time: press the mic and ask "simpler please". It shows the agent responds to you.

Rule: never wait in silence. While it thinks (the live outline pulses), say the next sentence of
your pitch.

### The 30-second video

Use it as the **opener**, not a replacement for the live demo:
- 0–8 s: a student stuck on a dense page (formula, table): the problem.
- 8–22 s: Ctrl+Shift+E, drag, the drawing and voice appear in place (use a real screen
  recording of TuJie).
- 22–30 s: the name, the one-line promise, "Select. See. Understand."

It also works as a safety net: if the live demo fails completely, replay the video and switch to
the offline Demo recordings.

### If the jury wants to try it themselves

- Hand them the mouse with the paper open. Tell them: "Press Ctrl+Shift+E and drag a box around
  anything you don't understand."
- Suggest a part you cached; a new part takes 15–40 s. Say so before they try.
- Esc closes an explanation. The bar at the bottom pauses or replays the voice and switches language.

### Starting and stopping (to show the jury)

- **Start:** double-click **TuJie** on the desktop (or `Start-TuJie.cmd` in the repo). It starts
  the agent and the app; the T appears in the tray.
- **Stop:** double-click **Stop TuJie** (or `Stop-TuJie.cmd`), or tray icon → Quit.
