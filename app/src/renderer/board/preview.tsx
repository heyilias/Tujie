// Dev-only review page for the glass board: http://127.0.0.1:5173/board-preview.html (npm run dev).
// It renders the real <Board> in a plain browser, with no Electron at all: a simulated screen
// (a document page) stands in for the desktop, the board lies over a selection on it, and the
// fixtures and the recorded run (contracts/fixtures) stand in for the agent. Pick a drawing and a
// glass, then play or scrub. The recording can play its real voice, conducted like the app.
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import { centreBoard, placeBoard, physicalToDip, type BoardInit, type BoardIntent, type DisplayMap } from "@shared/board";
import type { Source, Spec, StreamEvent } from "@shared/contracts";
import { recordedEvents, shiftRun } from "@shared/demoRun";
import type { Box } from "@shared/ipc/channels";
import { AudioQueue, HtmlAudioPlayer } from "../services/AudioQueue";
import { boardContentOf } from "../state/boardFeed";
import { demoEvents } from "../state/demo";
import { initialPanelState, reducePanel, type PanelState } from "../state/panelState";
import { Board } from "./Board";
import type { BoardTheme } from "./theme";
import { playheadMs, scheduleBoard, seekSteady, startSteady, steadyMs, toggleSteady, type SteadyClock } from "./timeline";

// ---- fixtures (read by Vite from the repo; nothing here ships in the app) ----
const specs = import.meta.glob<Spec>("../../../../contracts/fixtures/specs/*.json", { eager: true, import: "default" });
const sources = import.meta.glob<Source>("../../../../contracts/fixtures/sources/*.json", { eager: true, import: "default" });
const pairsFile = import.meta.glob<{ pairs: Record<string, string> }>("../../../../contracts/fixtures/pairs.json", { eager: true, import: "default" });
const runs = import.meta.glob<{ width: number; height: number; events: StreamEvent[] }>(
  "../../../../contracts/fixtures/recordings/*/run.json",
  { eager: true, import: "default" },
);
const pages = import.meta.glob<string>("../../../../contracts/fixtures/recordings/*/page.png", { eager: true, query: "?url", import: "default" });
const clipFiles = import.meta.glob<string>("../../../../contracts/fixtures/recordings/*/clips/*.wav", { eager: true, query: "?url", import: "default" });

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
}

/** A sample document page with the source's text set inside its selection box, as a PNG. */
function paperPage(source: Source): { url: string; box: Box } {
  const canvas = document.createElement("canvas");
  canvas.width = SCREEN.width * SCALE;
  canvas.height = SCREEN.height * SCALE;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fbfaf7";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#c9ccd2";
  // Faux paragraphs around the selection, so the glass has a page to frost.
  for (let y = 90; y < canvas.height - 60; y += 34) {
    const width = canvas.width - 280 - ((y * 37) % 220);
    g.fillRect(140, y, width, 12);
  }
  const [x1, y1, x2, y2] = scaleBox(source.screen_rect as Box);
  g.fillStyle = "#fbfaf7";
  g.fillRect(x1 - 10, y1 - 10, x2 - x1 + 20, y2 - y1 + 20);
  g.fillStyle = "#1f2328";
  g.font = `${Math.round(17 * SCALE)}px Georgia, serif`;
  const text = source.regions.find((r) => r.lines)?.lines?.join("\n") ?? source.text;
  const lineHeight = 26 * SCALE;
  let y = y1 + lineHeight * 0.8;
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (g.measureText(line + word).width > x2 - x1 && line.trim()) {
        g.fillText(line, x1, y);
        y += lineHeight;
        line = word.trimStart();
      } else line += word;
    }
    g.fillText(line, x1, y);
    y += lineHeight;
  }
  return { url: canvas.toDataURL("image/png"), box: [0, 0, canvas.width, canvas.height] };
}

/** Fixture boxes were made for a 1× screen; the simulated one is 1.5×. */
const scaleBox = (box: Box): Box => box.map((n) => Math.round(n * SCALE)) as Box;

function reduce(events: StreamEvent[]): PanelState {
  return events.reduce(reducePanel, reducePanel(initialPanelState, { event: "local_request_started" }));
}

function fixtureScene(specName: string): Scene {
  const spec = specByName[specName]!;
  const raw = sourceByName[pairs[specName]!]!;
  // Move the fixture's boxes onto the simulated 1.5× screen.
  const source = { ...raw, screen_rect: scaleBox(raw.screen_rect as Box), regions: raw.regions.map((r) => ({ ...r, box: scaleBox(r.box as Box) })) };
  const state = reduce(demoEvents({ name: specName, spec, source }));
  const page = paperPage(raw);
  const selection = physicalToDip(source.screen_rect as Box, display);
  return {
    name: specName,
    title: `${spec.type} · ${spec.title}`,
    state,
    init: {
      bounds: placeBoard(selection, { x: 0, y: 0, ...SCREEN }),
      display,
      backdrop: { blur: page, sharp: page, paper: "#fbfaf7" },
      selection: source.screen_rect as Box,
      demo: true,
    },
    screenUrl: page.url,
    screenBox: page.box,
    clips: [],
    voiced: false,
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
  const selection = physicalToDip(state.source!.screen_rect as Box, display);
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
      bounds: placeBoard(selection, { x: 0, y: 0, ...SCREEN }),
      display,
      backdrop: { blur: { url: pageUrl, box }, sharp: { url: pageUrl, box }, paper: "#ffffff" },
      selection: state.source!.screen_rect as Box,
      demo: true,
    },
    screenUrl: pageUrl,
    screenBox: box,
    clips,
    voiced: true,
  };
}

const CHOICES = [...recordingNames.map((n) => `recording:${n}`), ...Object.keys(pairs)];

function Preview() {
  const [choice, setChoice] = useState(CHOICES[0] ?? "");
  const [theme, setTheme] = useState<BoardTheme>(() => (window.matchMedia("(prefers-color-scheme: dark)").matches ? "lightboard" : "glass"));
  const [reduced, setReduced] = useState(false);
  const [centred, setCentred] = useState(false);
  const [withVoice, setWithVoice] = useState(true);
  const [open, setOpen] = useState(true);
  const [log, setLog] = useState<string[]>([]);
  const scene = useMemo(() => (choice.startsWith("recording:") ? recordingScene(choice.slice(10)) : fixtureScene(choice)), [choice]);
  const init = useMemo(
    () => (centred ? { ...scene.init, bounds: centreBoard({ x: 0, y: 0, ...SCREEN }) } : scene.init),
    [scene, centred],
  );
  const voiced = scene.voiced && withVoice;
  const content = useMemo(
    () => boardContentOf(scene.state, { uiLanguage: "en", voiced, hoveredId: null, demo: true }),
    [scene, voiced],
  );
  const end = useMemo(
    () => (scene.state.spec ? scheduleBoard({ spec: scene.state.spec, script: scene.state.script, narration: content.narration, voiced }).end : 0),
    [scene, content.narration, voiced],
  );

  // The clock: the voice's playhead (like the app's conductor), or a stopwatch you can scrub.
  const steadyRef = useRef<SteadyClock>(seekSteady(0, Date.now(), true));
  const queueRef = useRef<AudioQueue | null>(null);
  const lastHeadRef = useRef<{ clip: number; ms: number } | null>(null);
  const [audioOn, setAudioOn] = useState(false);
  const [, setTick] = useState(0);

  const stopVoice = useCallback(() => {
    queueRef.current?.clear();
    lastHeadRef.current = null;
    setAudioOn(false);
  }, []);
  const time = useCallback(() => {
    if (audioOn && queueRef.current) {
      const now = queueRef.current.now();
      if (now) lastHeadRef.current = now;
      if (!now && !queueRef.current.isBusy() && lastHeadRef.current) return end + 1;
      return playheadMs(content.narration, lastHeadRef.current);
    }
    return steadyMs(steadyRef.current, Date.now());
  }, [audioOn, content.narration, end]);

  useEffect(() => {
    stopVoice();
    steadyRef.current = startSteady(Date.now());
    setOpen(true);
  }, [scene, voiced, stopVoice]);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, []);

  const playing = audioOn ? !queueRef.current?.isPaused() && time() <= end : steadyRef.current.pausedAt === null && time() < end;

  const play = () => {
    if (voiced) {
      queueRef.current ??= new AudioQueue(new HtmlAudioPlayer(), () => undefined);
      const queue = queueRef.current;
      if (audioOn && queue.isBusy()) {
        if (queue.isPaused()) queue.resume();
        else queue.pause();
      } else {
        queue.clear();
        lastHeadRef.current = null;
        scene.state.narration.forEach((clip) => queue.enqueue({ elementId: clip.elementId, url: scene.clips[Number(clip.url.slice(5))] ?? "" }));
        setAudioOn(true);
      }
      return;
    }
    const now = Date.now();
    if (steadyMs(steadyRef.current, now) >= end) steadyRef.current = startSteady(now);
    else steadyRef.current = toggleSteady(steadyRef.current, now);
  };
  const replay = () => {
    stopVoice();
    if (voiced) return setTimeout(play, 0);
    steadyRef.current = startSteady(Date.now());
  };
  const onIntent = (intent: BoardIntent) => {
    setLog((lines) => [`${new Date().toLocaleTimeString()} ${JSON.stringify(intent)}`, ...lines].slice(0, 8));
    if (intent.kind === "toggle-pause") play();
    if (intent.kind === "replay") replay();
    if (intent.kind === "close") {
      stopVoice();
      setOpen(false);
    }
  };

  const ms = time();
  const screen = physicalToDip(scene.screenBox, display);
  return (
    <div style={{ display: "grid", gap: 14, padding: 16, font: "13px Segoe UI, system-ui, sans-serif", color: "#1f2328" }}>
      <aside style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", alignItems: "end", maxWidth: SCREEN.width }}>
        <strong style={{ fontSize: 15, width: "100%" }}>TuJie glass board · preview</strong>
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
            <option value="glass">glass (light frosted)</option>
            <option value="lightboard">lightboard (dark, glowing)</option>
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
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" onClick={play} data-testid="play">
            {playing ? "Pause" : "Play"}
          </button>
          <button type="button" onClick={replay}>
            From the start
          </button>
          {!open ? (
            <button type="button" onClick={() => setOpen(true)}>
              Reopen board
            </button>
          ) : null}
        </div>
        <label style={{ display: "grid", gap: 4 }}>
          Scrub · {(Math.min(ms, end) / 1000).toFixed(2)} s / {(end / 1000).toFixed(2)} s
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.ceil(end))}
            step={10}
            value={Math.min(ms, end)}
            data-testid="scrub"
            onChange={(e) => {
              stopVoice();
              steadyRef.current = seekSteady(Number(e.target.value), Date.now(), true);
              setTick((n) => n + 1);
            }}
          />
        </label>
        <p style={{ margin: 0, color: "#59636e", width: "100%" }}>
          Board keys (click the board first): Space pause, R replay, E example, A ask, P panel, T glass, Esc close.
        </p>
        <div style={{ fontFamily: "Consolas, monospace", fontSize: 11, color: "#59636e", whiteSpace: "pre-wrap" }} data-testid="log">
          {log.join("\n") || "Intents the board sends appear here."}
        </div>
      </aside>
      <section
        style={{ position: "relative", width: SCREEN.width, height: SCREEN.height, background: scene.init.backdrop.paper, boxShadow: "0 1px 3px rgba(0,0,0,.2)", overflow: "hidden" }}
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
              content={content}
              time={time}
              playing={playing}
              theme={theme}
              reducedMotion={reduced}
              onIntent={onIntent}
              onTheme={() => setTheme((t) => (t === "glass" ? "lightboard" : "glass"))}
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
