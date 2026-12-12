# TuJie demo run sheet (浦客松, 2 minutes)

## Night before (10 min)

1. Pull the latest code: `git pull` in the repo.
2. Close any old TuJie (tray icon → Quit) and any old agent window.
3. Double-click **TuJie** on the desktop (it runs `Start-TuJie.cmd`). By hand, the same is two
   PowerShell windows:

   ```powershell
   cd C:\Users\windows\Desktop\tujie\agent; uv run python -m tujie_agent
   ```

   ```powershell
   cd C:\Users\windows\Desktop\tujie\app; npm run dev
   ```

4. Open the paper (`attention is all you need.pdf`) at the zoom you will use on stage, and do
   each demo selection once (Ctrl+Shift+E, drag the box). This fills the cache, so on stage the
   same box draws in about a second instead of 20–40 s. Drag the same box on stage: a box that
   takes in another word misses the cache.

## The demo (about 2 minutes)

| # | Select | What to say | What they see |
|---|--------|-------------|---------------|
| 1 | Figure 1 (the Transformer diagram) | "Any figure: select it, TuJie explains it in place." | Boxes on each block, notes, spotlight tour, voice |
| 2 | The Encoder paragraph (§3.1) | "Dense text becomes a flow." | Step-by-step flow drawing with animation |
| 3 | Equation 1 (Attention(Q,K,V) = softmax…) | "Math is read the way you'd say it, with sliders to play." | Formula card, sliders, spoken maths |
| 4 | Table 3 (optional, if time) | "Tables: what the numbers mean." | Highlighted cells, takeaway |

Tips: one selection at a time; wait for the voice to start before talking over it. Esc closes.

## If anything goes wrong on stage (Wi-Fi, AI service slow)

The four selections above are recorded from real runs and replay with no network:
right-click the TuJie tray icon → **Demo** → the 🔊 items: "Transformer model architecture"
(Figure 1), "Transformer encoder layer flow", "Scaled Dot-Product Attention" (Equation 1),
"Transformer architecture ablations and scale" (Table 3).

Or start straight into a recording:

```powershell
cd C:\Users\windows\Desktop\tujie\app; $env:TUJIE_DEMO = "recording:paper_figure1"; npm run dev
```

## Showing the jury how to start and stop it

- Start: double-click **TuJie** on the desktop (or `Start-TuJie.cmd` in the repo). It starts the
  agent, waits until it is ready, then starts the app. The T icon appears in the tray.
- Use: Ctrl+Shift+E anywhere, drag a box.
- Stop: double-click **Stop TuJie** (or `Stop-TuJie.cmd`).
- On a new computer, make the two desktop shortcuts once:
  `powershell -ExecutionPolicy Bypass -File scripts\make-shortcuts.ps1`

## Avoid on stage

- Table 1 and Equation 2 (FFN): they work most of the time but are less reliable than the four above.
- Selecting a whole page: smaller selections are faster and clearer.

## Record a new backup

With the agent running: `cd agent; uv run python scripts/record_demo.py <crop.png> paper_<name>`
(a PNG of exactly what you select). It appears in the tray's Demo menu.
