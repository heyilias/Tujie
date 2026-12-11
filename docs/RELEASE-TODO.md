# TuJie — to-do before the hackathon and the release

Hackathon: **Dec 13, 2026** (浦客松 Pukesong, Agent track). Public release: after that.
Tick items as they land. Order inside each part is the order to do them.

---

## 1. Delete / clean up

- [ ] **7 old worktree branches** (`worktree-agent-*` in `.claude/worktrees/`). Two hold nothing new; five show unmerged commits but are most likely older copies of work already on `feat/animated-explanations`. Check each one, then remove the worktrees and branches.
- [ ] **`backup/before-publish`**: an old safety branch. Delete it once `main` holds the current work.
- [ ] **`feat/poster-redesign`**: already fully contained in `feat/animated-explanations`. Delete it.
- [ ] **Old remote branches** (`feat/latency`, `feat/edge-voice`, `fix/ocr-concurrency`, … 14 in all). Delete each one that is already merged, so the repo looks tidy when it goes public.
- [ ] **README "Status" notes** ("in development", "see the feature branches for each step"). Remove them; they read as unfinished.
- [ ] Nothing in the app itself needs deleting. Every feature is in use in the demo.

## 2. Must do for the hackathon (by Dec 13)

**The demo itself**
- [ ] **Merge `feat/animated-explanations` into `main`** (104 commits ahead). Judges will look at `main`.
- [ ] **Warm the demo cache**: run every demo selection once on the demo laptop so each one answers instantly on stage.
- [ ] **Demo script** (3 minutes): a table (grades + numbers race), a figure tour, a formula, a Chinese paragraph, a live switch EN → 中, then a spoken follow-up.
- [ ] **Backup video** of the same script, in case the venue network or the model proxy fails.
- [ ] **Offline fallback**: check that demo mode (replays fixtures, no network) works from the packaged build.
- [ ] **Voice-input key**: confirm the follow-up microphone works on the demo laptop and venue Wi-Fi.

**The pitch**
- [ ] **README rewrite**: what it is, one GIF, what it explains, how to install, the grounding promise. Short.
- [ ] **Proof numbers** from `eval/`: success rate across the selection types, time to first words (~4–8 s) and time to the full drawing (~10–18 s).
- [ ] **2–3 real users**: let classmates try it and quote them on the slide.
- [ ] **Slides**: problem → live demo → how it works (agent pipeline) → proof → what's next.

**The landing page**
- [ ] **Redo the design**: the current version in `site/` is not liked. Decide the direction first (see the question at the end).
- [ ] Hook the sign-up form to a real endpoint, so it can collect emails from the day of the hackathon.

## 3. Must do for a public release

**Install in one click (today a user needs Python, the agent and a `.env`)**
- [ ] **Bundle the agent**: package the Python agent as one exe (PyInstaller) and ship it in `extraResources`. The Electron app starts and stops it.
- [ ] **No key on the user's PC**: a small hosted proxy holds the model key. The app gets a per-device token on first run, which replaces `TUJIE_TOKEN` in `.env`.
- [ ] **Free-tier limit and usage counts** on the proxy, so cost stays under control.
- [ ] **First-run check**: Windows OCR language packs (English, Chinese), the microphone permission, and the shortcut not taken by another app. Each comes with a one-click fix or a clear message.
- [ ] **Auto-update** (electron-updater from GitHub Releases).
- [ ] **Code signing** (Azure Trusted Signing), so Windows SmartScreen does not warn "unknown publisher".
- [ ] **The landing page download button** points at the latest release.

**Trust and legal**
- [ ] **Privacy policy page**: what is captured (only the box), where it goes (the proxy and the model), and what is not kept.
- [ ] **Terms of use** and a contact email.
- [ ] **Crash and error reporting** that the user agrees to (opt-in), so you see failures from real machines.

## 4. Works for everyone

- [ ] **Different screens**: test at 100 %, 125 %, 150 % and 200 % scaling, on two monitors, and in dark and light apps.
- [ ] **Slow or no network**: the opening still shows, a clear message replaces silence, and Retry works.
- [ ] **Low-end laptops**: a 4 GB RAM machine, and check the animation stays smooth.
- [ ] **Windows 10 and Windows 11**, plus a fresh user account with no developer tools installed.
- [ ] **Accessibility**: captions on by default for deaf users, keyboard-only use, and reduced motion respected.
- [ ] **Languages**: the interface in English and 中文 everywhere, including errors, the tray and the first run.
- [ ] **Mac version**: later. Collect demand from the sign-up list first.

## 5. After the release (nice to have)

- [ ] Share an explanation as an image or GIF (free marketing).
- [ ] History / notebook of past explanations and the glossary.
- [ ] Reading levels (newcomer, student, expert).
- [ ] Pro plan for heavy use.
