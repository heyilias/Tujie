// Dev-only review page for the board: http://127.0.0.1:5173/board-preview.html (npm run dev).
// It renders the real <Board> in a plain browser, with no Electron at all: a simulated screen
// (a document page) stands in for the desktop and the board lies over all of it, as it does over
// the display: the selection outlined in place, the card docked beside it, the pill at the
// bottom. The fixtures and the recorded run (contracts/fixtures) stand in for the agent. Pick a
// drawing and a card style, then play or scrub. The recording can play its real voice,
// conducted like the app. Two of the eval's paper crops (eval/dataset) are pages too: a figure
// tour over a real chart, and copied text lit line by line.
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import { physicalToDip, type BoardContent, type BoardInit, type BoardIntent, type DisplayMap } from "@shared/board";
import type { GroundingResult, Source, Spec, StreamEvent } from "@shared/contracts";
import { recordedEvents, shiftRun } from "@shared/demoRun";
import type { Box } from "@shared/ipc/channels";
import { AudioQueue, HtmlAudioPlayer } from "../services/AudioQueue";
import { BOARD_END_MS, boardContentOf } from "../state/boardFeed";
import { demoEvents } from "../state/demo";
import { initialPanelState, reducePanel, type PanelState } from "../state/panelState";
import { Board } from "./Board";
import { EVAL_SCENES, evalScene, type EvalName } from "./previewEval";
import { MOTION_SCRIPTS, motionEvents } from "./previewMotion";
import { cropPage, fixturePage, groundOnLines, loadImage } from "./previewPages";
import { otherTheme, type BoardTheme } from "./theme";
import { planMotion, specEdges, steadyEnd } from "../motion/beats";
import { monotonic, narrationLength, planBoard, playheadMs, seekSteady, startSteady, steadyMs, toggleSteady, type BoardTimes, type SteadyClock } from "./timeline";

// ---- fixtures (read by Vite from the repo; nothing here ships in the app) ----
const specs = import.meta.glob<Spec>("../../../../contracts/fixtures/specs/*.json", { eager: true, import: "default" });
const sources = import.meta.glob<Source>("../../../../contracts/fixtures/sources/*.json", { eager: true, import: "default" });
const pairsFile = import.meta.glob<{ pairs: Record<string, string> }>("../../../../contracts/fixtures/pairs.json", { eager: true, import: "default" });
const runs = import.meta.glob<{ width: number; height: number; events: StreamEvent[] }>(
  "../../../../contracts/fixtures/recordings/*/run.json",
  { eager: true, import: "default" },
);
const pages = import.meta.glob<string>("../../../../contracts/fixtures/recordings/*/page.png", { eager: true, query: "?url", import: "default" });
const clipFiles = import.meta.glob<string>("../../../../contracts/fixtures/recordings/*/clips/*.{wav,mp3}", { eager: true, query: "?url", import: "default" });
const evalCrops = import.meta.glob<string>("../../../../eval/dataset/{chart-overfitting,para-backprop}.png", { eager: true, query: "?url", import: "default" });

const base = (path: string) => path.split("/").pop()!;
const pairs = Object.values(pairsFile)[0]?.pairs ?? {};
const specByName = Object.fromEntries(Object.entries(specs).map(([path, spec]) => [base(path), spec]));
const sourceByName = Object.fromEntries(Object.entries(sources).map(([path, source]) => [base(path), source]));
const recordingNames = Object.keys(runs).map((path) => path.split("/").slice(-2, -1)[0]!);

/** The simulated screen: CSS px, and its physical scale (a 150 % laptop, like the demo machine). */
const SCREEN = { width: 1240, height: 760 };
const SCALE = 1.5;
const display: DisplayMap = { dip: { x: 0, y: 0 }, physical: { x: 0, y: 0 }, scale: SCALE };

interface Scene {
  name: string;
  title: string;
  state: PanelState;
  init: BoardInit;
  /** The picture of the "screen" under the board (same image the board blurs). */
  screenUrl: string;
  screenBox: Box;
  clips: string[];
  voiced: boolean;
  /** A simulated voice (no audio): the narration's length; the scrubber moves its playhead. */
  sim: number | null;
}

/**
 * The board covers the simulated screen, as it covers the display in the app; the work area
 * leaves a taskbar's height at the bottom.
 */
const STAGE = {
  bounds: { x: 0, y: 0, width: SCREEN.width, height: SCREEN.height },
  workArea: { x: 0, y: 0, width: SCREEN.width, height: SCREEN.height - 36 },
  hotkey: "Ctrl+Shift+E",
};

/** A simulated voice starts this long after the drawing (the lesson intro plays first). */
const SIM_VOICE_AFTER = 3000;

/** Fixture boxes were made for a 1× screen; the simulated one is 1.5×. */
const scaleBox = (box: Box): Box => box.map((n) => Math.round(n * SCALE)) as Box;

function reduce(events: StreamEvent[]): PanelState {
  return events.reduce(reducePanel, reducePanel(initialPanelState, { event: "local_request_started" }));
}

/** The events with the drawing's grounding replaced (a better OCR than the demo's). */
function withGrounding(events: StreamEvent[], ground: (g: GroundingResult[]) => GroundingResult[]): StreamEvent[] {
  return events.map((e) => (e.event === "spec_final" ? { ...e, grounding: ground(e.grounding ?? []) } : e));
}

/** An eval crop on the page at (110, 110) CSS px, at 1.5 physical px per crop px (crisp). */
function evalSceneOf(name: EvalName, image: HTMLImageElement, motion = false): Scene {
  const origin: [number, number] = [110 * SCALE, 110 * SCALE];
  const scene = evalScene(name, image, { origin, zoom: SCALE });
  const page = cropPage(image, SCREEN, SCALE, origin, SCALE);
  const requestId = `demo-eval-${name}`;
  const state = reduce([
    { event: "routed", request_id: requestId, protocol_version: 1, visual_type: scene.spec.type, language: scene.spec.language },
    { event: "spec_final", request_id: requestId, spec: scene.spec, grounding: scene.grounding, source: scene.source },
    ...(motion ? motionEvents(`eval:${name}`, requestId, scene.spec.language) : []),
    { event: "done", request_id: requestId, total_ms: 0, total_cost_cny: 0 },
  ] as StreamEvent[]);
  const selection = scene.source.screen_rect as Box;
  return {
    name: motion ? `motion:eval:${name}` : `eval:${name}`,
    title: `eval · ${scene.spec.title}`,
    state,
    init: {
      ...STAGE,
      display,
      backdrop: { blur: null, sharp: page, paper: "transparent" },
      selection,
      demo: true,
    },
    screenUrl: page.url,
    screenBox: page.box,
    clips: [],
    voiced: false,
    sim: motion ? SIM_VOICE_AFTER + narrationLength(state.narration) : null,
  };
}

/** A fixture, with its motion script and a simulated voice when `motion` (previewMotion.ts). */
function fixtureScene(specName: string, motion = false): Scene {
  const fixture = specByName[specName]!;
  // A box anchor is in crop px, and the crop is the selection at physical resolution: on the
  // 1.5× screen the fixture's crop is 1.5× bigger too.
  const spec: Spec = {
    ...fixture,
    elements: fixture.elements.map((e) =>
      e.anchor && "box" in e.anchor ? { ...e, anchor: { box: scaleBox(e.anchor.box as Box) } } : e,
    ) as Spec["elements"],
  };
  const raw = sourceByName[pairs[specName]!]!;
  // Move the fixture's boxes onto the simulated 1.5× screen.
  const source = { ...raw, screen_rect: scaleBox(raw.screen_rect as Box), regions: raw.regions.map((r) => ({ ...r, box: scaleBox(r.box as Box) })) };
  // The page records where it set each line, as an OCR would find them: quotes light up by line.
  const page = fixturePage(raw, SCREEN, SCALE);
  const events = demoEvents({ name: specName, spec, source });
  // The script and the voice come after the drawing, before the run is done (as live).
  if (motion) events.splice(events.length - 1, 0, ...motionEvents(specName, events[0]!.request_id, spec.language));
  const state = reduce(withGrounding(events, (g) => groundOnLines(spec, g, page.lines)));
  return {
    name: motion ? `motion:${specName}` : specName,
    title: `${spec.type} · ${spec.title}`,
    state,
    init: {
      ...STAGE,
      display,
      backdrop: { blur: null, sharp: page, paper: "transparent" },
      selection: source.screen_rect as Box,
      demo: true,
    },
    screenUrl: page.url,
    screenBox: page.box,
    clips: [],
    voiced: false,
    sim: motion ? SIM_VOICE_AFTER + narrationLength(state.narration) : null,
  };
}

function recordingScene(name: string): Scene {
  const run = Object.entries(runs).find(([path]) => path.includes(`/${name}/`))![1];
  const pageUrl = Object.entries(pages).find(([path]) => path.includes(`/${name}/`))![1];
  // The page sits on the simulated screen at (60, 70) CSS px; its boxes move with it.
  const origin = { x: 60 * SCALE, y: 70 * SCALE };
  const events = shiftRun(recordedEvents(run.events, `demo-${name}`), origin.x, origin.y);
  let n = 0;
  const audioEvents = events.map((e) => (e.event === "audio" ? { ...e, url: `clip:${n++}` } : e));
  const state = reduce(audioEvents);
  const box: Box = [origin.x, origin.y, origin.x + run.width, origin.y + run.height];
  const clips = Object.entries(clipFiles)
    .filter(([path]) => path.includes(`/${name}/`))
    .sort(([a], [b]) => Number(a.match(/clip(\d+)/)![1]) - Number(b.match(/clip(\d+)/)![1]))
    .map(([, url]) => url);
  // The recorded audio events name clips/clipN.wav in order.
  return {
    name: `recording:${name}`,
    title: `recording · ${state.spec?.title ?? name}`,
    state,
    init: {
      ...STAGE,
      display,
      backdrop: { blur: null, sharp: { url: pageUrl, box }, paper: "transparent" },
      selection: state.source!.screen_rect as Box,
      demo: true,
    },
    screenUrl: pageUrl,
    screenBox: box,
    clips,
    voiced: true,
    sim: null,
  };
}

const MOTION_CHOICES = Object.keys(MOTION_SCRIPTS)
  .filter((name) => name in pairs || name.startsWith("eval:"))
  .map((name) => `motion:${name}`);
const CHOICES = [...MOTION_CHOICES, ...recordingNames.map((n) => `recording:${n}`), ...EVAL_SCENES.map((n) => `eval:${n}`), ...Object.keys(pairs)];
/** A live run's moments (ms after the selection): reading, the elements streaming, the drawing. */
const LIVE = { partialAt: 1200, labelEvery: 450, finalAt: 4200 };

function Preview() {
  const [choice, setChoice] = useState(CHOICES[0] ?? "");
  const [theme, setTheme] = useState<BoardTheme>("card");
  const [reduced, setReduced] = useState(false);
  const [centred, setCentred] = useState(false);
  const [withVoice, setWithVoice] = useState(true);
  // A voice question, simulated: the pill's waveform as if the microphone heard speech.
  const listeningRef = useRef(false);
  const [listening, setListening] = useState(false);
  const mic = useCallback((): number[] | null => {
    if (!listeningRef.current) return null;
    const t = performance.now() / 1000;
    // Syllables (~4 a second) under a slower phrase envelope; lower bands (the middle) louder.
    const loud = (0.35 + 0.65 * Math.abs(Math.sin(t * Math.PI * 4.2))) * (0.75 + 0.25 * Math.sin(t * 1.3));
    return Array.from({ length: 30 }, (_, i) => {
      const edge = Math.abs(i - 14.5) / 14.5;
      return Math.max(0, Math.min(1, loud * (1 - edge * 0.7) * (0.8 + 0.2 * Math.sin(i * 2.1 + t * 9))));
    });
  }, []);
  const [open, setOpen] = useState(true);
  const [log, setLog] = useState<string[]>([]);
  // The eval crops are drawn onto the page: they load first.
  const [crops, setCrops] = useState<Partial<Record<EvalName, HTMLImageElement>>>({});
  useEffect(() => {
    for (const name of EVAL_SCENES) {
      const url = Object.entries(evalCrops).find(([path]) => path.endsWith(`/${name}.png`))?.[1];
      if (url) void loadImage(url).then((image) => setCrops((all) => ({ ...all, [name]: image })));
    }
  }, []);
  const scene = useMemo(() => {
    if (choice.startsWith("recording:")) return recordingScene(choice.slice(10));
    if (choice.startsWith("motion:eval:")) {
      const image = crops[choice.slice(12) as EvalName];
      return image ? evalSceneOf(choice.slice(12) as EvalName, image, true) : fixtureScene(Object.keys(pairs)[0]!);
    }
    if (choice.startsWith("motion:") && !choice.startsWith("motion:eval:")) return fixtureScene(choice.slice(7), true);
    if (choice.startsWith("eval:")) {
      const image = crops[choice.slice(5) as EvalName];
      return image ? evalSceneOf(choice.slice(5) as EvalName, image) : fixtureScene(Object.keys(pairs)[0]!);
    }
    return fixtureScene(choice);
  }, [choice, crops]);
  // "Centred" is a fixture demo's layout: no selection, the card in the middle of the screen.
  const init = useMemo(() => (centred ? { ...scene.init, selection: null } : scene.init), [scene, centred]);
  const voiced = scene.voiced && withVoice;
  const sim = scene.sim;
  const content = useMemo(
    () => boardContentOf(scene.state, { uiLanguage: "en", voiced: voiced || sim !== null, hoveredId: null, demo: true }),
    [scene, voiced, sim],
  );
  // The beats the board plays, for jumping to each (a simulated voice's, else the steady pen's).
  const motionPlan = useMemo(() => {
    const spec = scene.state.spec;
    if (!spec) return null;
    const board = planBoard({ spec, script: content.script, narration: content.narration, voiced: content.voiced });
    return planMotion({
      script: content.script,
      narration: content.narration,
      steady: board.steady,
      voiced: content.voiced,
      lesson: content.lesson,
      known: new Set(spec.elements.map((e) => e.id)),
      type: spec.type,
      edges: specEdges(spec.body),
    });
  }, [scene, content]);
  const beats = motionPlan ? (motionPlan.voice ?? motionPlan.steady) : [];
  // The steady pen's length (it never waits for the voice, so this is the scrub range); with a
  // simulated voice, the narration's.
  const end = useMemo(
    () => sim ?? (scene.state.spec ? steadyEnd(scene.state.spec, scene.state.script, scene.state.lesson) : 0),
    [scene, sim],
  );

  // A live run, replayed with its real timing: the board opens reading the selection, the
  // elements stream in, the drawing arrives, and the voice comes LATE_VOICE_MS after it (live,
  // TTS puts the first audio 10+ s behind the drawing). The pen must not wait for it.
  const [live, setLive] = useState<{ start: number } | null>(null);
  const [lateVoice, setLateVoice] = useState(6000);
  const liveAt = live ? Date.now() - live.start : null;
  const phase = liveAt === null ? "done" : liveAt < LIVE.partialAt ? "reading" : liveAt < LIVE.finalAt ? "partial" : liveAt < LIVE.finalAt + lateVoice ? "drawing" : "voice";
  const shownContent = useMemo((): BoardContent => {
    if (phase === "done" || phase === "voice") return content;
    const labels = (scene.state.spec?.elements ?? []).map((e) => e.label);
    if (phase === "reading") return { ...content, status: "waiting", spec: null, partialTitle: null, partialLabels: [], narration: [], script: [] };
    if (phase === "partial") {
      const shown = Math.floor(((liveAt ?? 0) - LIVE.partialAt) / LIVE.labelEvery) + 1;
      return { ...content, status: "routed", spec: null, partialTitle: scene.state.spec?.title ?? null, partialLabels: labels.slice(0, shown), narration: [] };
    }
    // The drawing is here; the narration (and its clips) are not yet.
    return { ...content, narration: [] };
  }, [phase, content, scene, liveAt]);

  // The clock, as the app composes it: the steady pen (always), and the voice's playhead once
  // audio plays. What the board shows never steps back.
  const steadyRef = useRef<SteadyClock>(seekSteady(0, Date.now(), true));
  const queueRef = useRef<AudioQueue | null>(null);
  const lastHeadRef = useRef<{ clip: number; ms: number } | null>(null);
  const shownRef = useRef<{ draw: number | null; voice: number | null }>({ draw: null, voice: null });
  const [audioOn, setAudioOn] = useState(false);
  const [, setTick] = useState(0);

  const stopVoice = useCallback(() => {
    queueRef.current?.clear();
    lastHeadRef.current = null;
    setAudioOn(false);
  }, []);
  const time = useCallback((): BoardTimes => {
    const now = Date.now();
    let draw = steadyMs(steadyRef.current, now);
    let voice: number | null = null;
    // A simulated voice: it starts SIM_VOICE_AFTER the drawing (live it comes later still), then
    // its playhead is the scrubbed clock.
    if (sim !== null) voice = draw < SIM_VOICE_AFTER ? null : draw >= sim ? BOARD_END_MS : draw - SIM_VOICE_AFTER;
    if (audioOn && queueRef.current) {
      const head = queueRef.current.now();
      if (head) lastHeadRef.current = head;
      if (!head && !queueRef.current.isBusy() && lastHeadRef.current) {
        voice = BOARD_END_MS;
        draw = Math.max(draw, end);
      } else if (lastHeadRef.current) voice = playheadMs(content.narration, lastHeadRef.current);
    }
    const shown = shownRef.current;
    shown.draw = monotonic(shown.draw, draw);
    shown.voice = monotonic(shown.voice, voice);
    return { draw: shown.draw ?? 0, voice: shown.voice };
  }, [audioOn, content.narration, end, sim]);

  const startVoice = useCallback(() => {
    queueRef.current ??= new AudioQueue(new HtmlAudioPlayer(), () => undefined);
    const queue = queueRef.current;
    queue.clear();
    lastHeadRef.current = null;
    scene.state.narration.forEach((clip) => queue.enqueue({ elementId: clip.elementId, url: scene.clips[Number(clip.url.slice(5))] ?? "" }));
    setAudioOn(true);
  }, [scene]);

  useEffect(() => {
    stopVoice();
    setLive(null);
    steadyRef.current = startSteady(Date.now());
    shownRef.current = { draw: null, voice: null };
    setOpen(true);
  }, [scene, voiced, stopVoice]);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, []);
  // The live run's moments: the pen starts with the drawing, the voice comes late.
  const phaseRef = useRef(phase);
  useEffect(() => {
    const was = phaseRef.current;
    phaseRef.current = phase;
    if (was === phase || !live) return;
    if (phase === "drawing") {
      steadyRef.current = startSteady(Date.now());
      shownRef.current = { draw: null, voice: null };
    }
    if (phase === "voice") {
      if (voiced) startVoice();
      setLive(null);
    }
  }, [phase, live, voiced, startVoice]);

  const t = time();
  const voicePlaying = audioOn && !!queueRef.current?.isBusy() && !queueRef.current.isPaused();
  const playing = (steadyRef.current.pausedAt === null && t.draw < end) || voicePlaying;

  const play = () => {
    const now = Date.now();
    if (voiced) {
      const queue = queueRef.current;
      if (audioOn && queue?.isBusy()) {
        // Pause or resume the voice, and the pen with it.
        if (queue.isPaused()) queue.resume();
        else queue.pause();
        if ((steadyRef.current.pausedAt !== null) !== queue.isPaused()) steadyRef.current = toggleSteady(steadyRef.current, now);
      } else {
        steadyRef.current = startSteady(now);
        shownRef.current = { draw: null, voice: null };
        startVoice();
      }
      return;
    }
    if (steadyMs(steadyRef.current, now) >= end) steadyRef.current = startSteady(now);
    else steadyRef.current = toggleSteady(steadyRef.current, now);
  };
  const replay = () => {
    stopVoice();
    setLive(null);
    shownRef.current = { draw: null, voice: null };
    if (voiced) return setTimeout(play, 0);
    steadyRef.current = startSteady(Date.now());
  };
  const runLive = () => {
    stopVoice();
    steadyRef.current = seekSteady(0, Date.now(), true);
    shownRef.current = { draw: null, voice: null };
    phaseRef.current = "reading";
    setOpen(true);
    setLive({ start: Date.now() });
  };
  const onIntent = (intent: BoardIntent) => {
    setLog((lines) => [`${new Date().toLocaleTimeString()} ${JSON.stringify(intent)}`, ...lines].slice(0, 8));
    if (intent.kind === "toggle-pause") play();
    if (intent.kind === "replay") replay();
    if (intent.kind === "close") {
      stopVoice();
      setLive(null);
      setOpen(false);
    }
  };

  const ms = t.draw;
  /** Jumps the (paused) clock to `at` ms: the scrubber and the beat buttons. */
  function seek(at: number) {
    stopVoice();
    setLive(null);
    shownRef.current = { draw: null, voice: null };
    steadyRef.current = seekSteady(at, Date.now(), true);
    setTick((n) => n + 1);
  }
  const screen = physicalToDip(scene.screenBox, display);
  return (
    <div style={{ display: "grid", gap: 14, padding: 16, font: "13px Segoe UI, system-ui, sans-serif", color: "#1f2328" }}>
      <aside style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", alignItems: "end", maxWidth: SCREEN.width }}>
        <strong style={{ fontSize: 15, width: "100%" }}>TuJie board · preview</strong>
        <label style={{ display: "grid", gap: 4 }}>
          Drawing
          <select value={choice} onChange={(e) => setChoice(e.target.value)} data-testid="spec">
            {CHOICES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          Glass
          <select value={theme} onChange={(e) => setTheme(e.target.value as BoardTheme)} data-testid="theme">
            <option value="card">card (the poster's)</option>
            <option value="lightboard">lightboard (glowing ink)</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={reduced} onChange={(e) => setReduced(e.target.checked)} /> reduced motion (fade)
        </label>
        <label>
          <input type="checkbox" checked={centred} onChange={(e) => setCentred(e.target.checked)} /> centred (fixture demo layout)
        </label>
        {scene.voiced ? (
          <label>
            <input type="checkbox" checked={withVoice} onChange={(e) => setWithVoice(e.target.checked)} /> conducted by the recorded voice
          </label>
        ) : null}
        <label>
          <input
            type="checkbox"
            checked={listening}
            data-testid="listening"
            onChange={(e) => {
              listeningRef.current = e.target.checked;
              setListening(e.target.checked);
            }}
          />{" "}
          a voice question (simulated microphone)
        </label>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" onClick={play} data-testid="play">
            {playing ? "Pause" : "Play"}
          </button>
          <button type="button" onClick={replay}>
            From the start
          </button>
          <button type="button" onClick={runLive} data-testid="live">
            Simulate a live run
          </button>
          {!open ? (
            <button type="button" onClick={() => setOpen(true)}>
              Reopen board
            </button>
          ) : null}
        </div>
        <label style={{ display: "grid", gap: 4 }}>
          Live: voice comes (ms after the drawing)
          <input type="number" min={0} step={500} value={lateVoice} onChange={(e) => setLateVoice(Number(e.target.value))} style={{ width: 90 }} data-testid="late" />
        </label>
        <span data-testid="phase" style={{ fontFamily: "Consolas, monospace", fontSize: 12 }}>
          {live ? `live: ${phase} · ${((liveAt ?? 0) / 1000).toFixed(1)} s` : ""} {t.voice !== null ? `voice ${(Math.min(t.voice, 99999) / 1000).toFixed(2)} s` : "no voice yet"}
        </span>
        <label style={{ display: "grid", gap: 4 }}>
          Scrub · {(Math.min(ms, end) / 1000).toFixed(2)} s / {(end / 1000).toFixed(2)} s
          <input
            type="range"
            min={0}
            // A whole number of steps, so the far end is the end (not a frame before it).
            max={Math.max(10, Math.ceil(end / 10) * 10)}
            step={10}
            value={Math.min(ms, end)}
            data-testid="scrub"
            onChange={(e) => seek(Number(e.target.value))}
          />
        </label>
        {beats.length > 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center", width: "100%" }} data-testid="beats">
            <span style={{ color: "#59636e" }}>Jump to a beat (mid-motion):</span>
            {motionPlan?.intro ? (
              <button type="button" onClick={() => seek(Math.round((motionPlan.intro?.end ?? 0) * 0.6))}>
                lesson
              </button>
            ) : null}
            {beats.map((b, i) => (
              <button key={i} type="button" data-beat={b.action} data-start={b.start + (sim !== null ? SIM_VOICE_AFTER : 0)} onClick={() => seek(Math.min(b.end - 400, b.start + 1100) + (sim !== null ? SIM_VOICE_AFTER : 0))}>
                {i + 1} {b.action}
              </button>
            ))}
          </div>
        ) : null}
        <p style={{ margin: 0, color: "#59636e", width: "100%" }}>
          Board keys (click the board first): Space pause, R replay, E example, A ask, P panel, T glass, Esc close.
        </p>
        <div style={{ fontFamily: "Consolas, monospace", fontSize: 11, color: "#59636e", whiteSpace: "pre-wrap" }} data-testid="log">
          {log.join("\n") || "Intents the board sends appear here."}
        </div>
      </aside>
      <section
        style={{ position: "relative", width: SCREEN.width, height: SCREEN.height, background: "#f4f4f2", boxShadow: "0 1px 3px rgba(0,0,0,.2)", overflow: "hidden" }}
      >
        <img alt="" src={scene.screenUrl} style={{ position: "absolute", left: screen.x, top: screen.y, width: screen.width, height: screen.height }} />
        {open ? (
          <div
            style={{ position: "absolute", left: init.bounds.x, top: init.bounds.y, width: init.bounds.width, height: init.bounds.height }}
            data-testid="board"
          >
            <Board
              key={`${scene.name}:${voiced}`}
              init={init}
              content={shownContent}
              time={time}
              mic={mic}
              playing={playing}
              theme={theme}
              reducedMotion={reduced}
              onIntent={onIntent}
              onTheme={() => setTheme((t) => otherTheme(t))}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
