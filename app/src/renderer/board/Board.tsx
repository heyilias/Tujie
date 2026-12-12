// The board: the explanation, where the user is looking. It lies over the whole display and lets
// the page show through untouched: a glowing gradient outline on the selection (with a scan
// while TuJie reads), the source lines marked in place as the voice reaches them, the
// explanation card docked beside the selection (a poster-style card the drawing writes itself
// onto), a thin connector between the two, and the command pill at the bottom of the screen.
// A pure view: everything it shows comes in as props (the board window feeds it from main and
// the panel; the browser preview feeds it from fixtures), and everything the user asks for
// goes out through `onIntent`. The one clock is `time()`, read every animation frame.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import {
  cardArea,
  centreBoard,
  clipToPane,
  connectorPath,
  dockCard,
  physicalToPane,
  pillRect,
  sourceBoxesFor,
  type BoardContent,
  type BoardInit,
  type BoardIntent,
  type Dock,
} from "@shared/board";
import type { FigureBody, FlowBody, FormulaBody, Language, Spec } from "@shared/contracts";
import type { Rect } from "@shared/geometry";
import type { Box } from "@shared/ipc/channels";
import { t, type MessageKey } from "../i18n";
import { SpecRenderer } from "../panel/SpecView";
import { FigureSketch } from "../renderers/FigureSketch";
import { NumbersRace } from "../renderers/NumbersRace";
import { IsoFlow } from "../renderers/IsoFlow";
import { figureParts, planFigure } from "../renderers/figurePlan";
import { beatClock, planMotion, specEdges, type MotionPlan } from "../motion/beats";
import { captionAt, captionKey, type Caption } from "../motion/captions";
import { MotionLayer } from "../motion/layer";
import { lessonAt, lessonTokens } from "../motion/lesson";
import { LessonIntro, LessonLine, applyLesson, settleVector, type SettleVector } from "../motion/LessonView";
import { frameAt } from "../motion/motionAt";
import { BOARD_END_MS } from "../state/boardFeed";
import { HOOK_CLIP } from "../state/panelState";
import { marksAt } from "../state/conductor";
import { CARD_CHROME, TEXT_SCALE, cardWant, drawingRoom, fitZoom, grow, takeawayParts, type Size } from "./card";
import { DrawLayer } from "./draw";
import { LOGO_GRADIENT, Logo } from "./Logo";
import { Pill, type PillStatus } from "./Pill";
import { boardCss, chipOf, chipVars, type BoardTheme, type Chip } from "./theme";
import { clipAt, currentOf, planBoard, progressOf, type BoardPlan, type BoardTimes } from "./timeline";
import { KEY_HINT, initialToolbar, keyAction, reduceToolbar, toolbarButtons, toolbarVisible, type BoardAction } from "./toolbar";

export interface BoardProps {
  init: BoardInit;
  content: BoardContent | null;
  /** The board's times now (the steady pen's, and the voice's once it plays), read every frame. */
  time: () => BoardTimes;
  /** While the user asks by voice: the microphone's level per waveform bar, read every frame. */
  mic?: () => number[] | null;
  playing: boolean;
  theme: BoardTheme;
  reducedMotion: boolean;
  onIntent: (intent: BoardIntent) => void;
  onTheme: () => void;
  /** The pointer moved onto (true) or off (false) the card or the pill: clicks go to the board then. */
  onInteractive?: (on: boolean) => void;
}

/** Types drawn as one SVG keep their own width; the others are laid out at a reading width. */
// Drawings that lay themselves out for `room` and may be as wide as they ask. Everything else (a
// formula included: it shrinks its equation to fit) is held to the room's width.
const SVG_TYPES = new Set(["flow", "concept_map"]);
/** The outline sits this far outside the selection, so it never touches the selected text. */
const RING_OUT = 5;

interface Cursor {
  current: string | null;
  /** Word boxes lit by the voice (physical px); the last is being spoken. */
  words: Box[];
  /** Elements already drawn: their source lines stay underlined. */
  seen: string[];
  status: PillStatus;
  /** The script line being said (its index), when the voice is on one. */
  segment: number | null;
}

const EMPTY: Cursor = { current: null, words: [], seen: [], status: "reading", segment: null };

const sameCursor = (a: Cursor, b: Cursor) =>
  a.current === b.current &&
  a.segment === b.segment &&
  a.status === b.status &&
  a.seen.join() === b.seen.join() &&
  a.words.length === b.words.length &&
  a.words.every((w, i) => w.join() === b.words[i]!.join());

/** What the pill says TuJie is doing, at `t`. */
function statusAt(content: BoardContent | null, t: BoardTimes, playing: boolean): PillStatus {
  if (!content) return "reading";
  if (content.status === "error") return "error";
  // Once the opening sentence is on the card the reading is over: the drawing is on its way.
  if (!content.spec)
    return content.hook || content.status === "routed" || content.status === "drawing" || content.partialLabels.length > 0 ? "drawing" : "reading";
  if (t.voice !== null) {
    if (t.voice >= BOARD_END_MS - 1) return "done";
    return playing ? "speaking" : "paused";
  }
  if (content.voiced && content.status !== "done") return "drawing";
  return playing ? "drawing" : "done";
}

export function Board(props: BoardProps) {
  const { init, content, theme, reducedMotion, onIntent } = props;
  const spec = content?.spec ?? null;
  const language = content?.uiLanguage ?? spec?.language ?? "en";
  const size = { width: init.bounds.width, height: init.bounds.height };
  const selection = init.selection ?? (content?.source?.screen_rect as Box | undefined) ?? null;
  const selectionPane = selection ? physicalToPane(selection, init.display, init.bounds) : null;
  const selectionPaneRef = useRef(selectionPane);
  selectionPaneRef.current = selectionPane;
  const work: Rect = init.workArea
    ? { x: init.workArea.x - init.bounds.x, y: init.workArea.y - init.bounds.y, width: init.workArea.width, height: init.workArea.height }
    : { x: 0, y: 0, ...size };
  const pill = pillRect(work);
  const area = cardArea(work, pill);

  const plan = useMemo<BoardPlan | null>(
    () =>
      spec
        ? planBoard({ spec, script: content?.script ?? [], narration: content?.narration ?? [], voiced: content?.voiced ?? false })
        : null,
    [spec, content?.script, content?.narration, content?.voiced],
  );
  const planRef = useRef(plan);
  planRef.current = plan;
  // Each element's chip: its key word in the card and its source lines on the page share it.
  const chips = useMemo(() => new Map<string, Chip>((spec?.elements ?? []).map((e, i) => [e.id, chipOf(i)])), [spec]);
  const chipsRef = useRef(chips);
  chipsRef.current = chips;
  // Each spoken line's motion, and the lesson before the first, on the same clock.
  // The narrator sends null for no lesson; a hook that is not text is no lesson either.
  const lesson = typeof content?.lesson?.hook === "string" && content.lesson.hook.trim() ? content.lesson : null;
  const motion = useMemo<MotionPlan | null>(
    () =>
      plan
        ? planMotion({
            script: content?.script ?? [],
            narration: content?.narration ?? [],
            steady: plan.steady,
            voiced: content?.voiced ?? false,
            lesson,
            known: new Set(spec?.elements.map((e) => e.id) ?? []),
            type: spec?.type,
            edges: specEdges(spec?.body),
            heard: Boolean(content?.hook),
          })
        : null,
    [plan, spec, content?.script, content?.narration, content?.voiced, lesson, content?.hook],
  );
  const beatRef = useRef(-1);
  const motionRef = useRef(motion);
  motionRef.current = motion;
  // A formula's variables are found in the typeset formula by their symbols.
  const symbols = useMemo(
    () =>
      spec?.type === "formula"
        ? new Map((spec.body as FormulaBody).variables.map((v) => [v.element_id, v.symbol] as [string, string]))
        : undefined,
    [spec],
  );

  // ---- the clock → the cursor (what is being said) and the pen (what is drawn) ----
  const [cursor, setCursor] = useState<Cursor>(EMPTY);
  const cursorRef = useRef(cursor);
  const [localHover, setLocalHover] = useState<string | null>(null);
  const hovered = localHover ?? content?.hoveredId ?? null;
  const hoveredRef = useRef(hovered);
  hoveredRef.current = hovered;
  const drawRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const layerRef = useRef<DrawLayer | null>(null);
  const motionBoxRef = useRef<HTMLDivElement>(null);
  const motionSvgRef = useRef<SVGSVGElement>(null);
  const motionLayerRef = useRef<MotionLayer | null>(null);
  const introRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const settleRef = useRef<{ key: string; vector: SettleVector | null } | null>(null);
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;
  const timeRef = useRef(props.time);
  timeRef.current = props.time;
  const contentRef = useRef(content);
  contentRef.current = content;
  const playingRef = useRef(props.playing);
  playingRef.current = props.playing;
  // Captions (CC): the spoken words on the card. The user's choice is kept for next time.
  const [captions, setCaptions] = useState(() => readCaptions());
  const toggleCaptions = () =>
    setCaptions((on) => {
      writeCaptions(!on);
      return !on;
    });
  const toggleCaptionsRef = useRef(toggleCaptions);
  toggleCaptionsRef.current = toggleCaptions;
  // The words being spoken, reel-style: re-rendered only when the line or the word changes.
  const [caption, setCaption] = useState<{ clip: string; hook: boolean; caption: Caption } | null>(null);
  const captionRef = useRef("");
  const captionNow = (t: BoardTimes) => {
    const c = contentRef.current;
    let next: { clip: string; hook: boolean; caption: Caption } | null = null;
    let key = "";
    if (c?.voiced && t.voice !== null && t.voice < BOARD_END_MS - 1) {
      const head = clipAt(c.narration, t.voice);
      const clip = head ? c.narration[head.clip] : undefined;
      if (head && clip?.text) {
        const hook = clip.elementId === HOOK_CLIP;
        // The hook is shown whole (big, while the drawing is built); other lines a few words at a time.
        const found = captionAt(clip.text, clip.marks, clip.durationMs, head.ms, hook && !c.spec ? Infinity : undefined);
        if (found) {
          next = { clip: `${c.requestId}:${head.clip}`, hook, caption: found };
          key = `${next.clip}:${hook && !c.spec ? "big" : "line"}:${captionKey(head.clip, found)}`;
        }
      }
    }
    if (key !== captionRef.current) {
      captionRef.current = key;
      setCaption(next);
    }
  };

  const cursorAt = (t: BoardTimes): Cursor => {
    const c = contentRef.current;
    const p = planRef.current;
    const status = statusAt(c, t, playingRef.current);
    if (!c || !p || !c.spec) return { ...EMPTY, status };
    const current = currentOf(p, c.narration, t);
    let words: Box[] = [];
    // Word marks follow the voice only.
    const head = c.voiced && t.voice !== null ? clipAt(c.narration, t.voice) : null;
    const clip = head ? c.narration[head.clip] : undefined;
    if (head && clip?.part === "read") words = marksAt({ script: c.script }, { ...clip, url: "" }, head.ms).map((m) => m.box);
    const seen = c.spec.elements.filter((e) => e.id !== current && progressOf(p, e.id, false, t) >= 0.98).map((e) => e.id);
    // The line being said: its beat's window holds the moment (two lines may share an element).
    const m = motionRef.current;
    const clock = m ? beatClock(m, t, c.voiced) : null;
    const beat = clock?.beats.find((b) => clock.ms >= b.start && clock.ms < b.end);
    return { current, words, seen, status, segment: beat ? beat.index : null };
  };

  /**
   * A card that scrolls brings what the line is about into view as the line starts: sideways at
   * once (callouts are placed in what is in view), up and down smoothly.
   */
  const bringIntoView = (els: Element[]) => {
    const body = cardRef.current?.querySelector<HTMLElement>(".tjb-body");
    if (!body || els.length === 0) return;
    let rects = els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 || r.height > 0);
    if (rects.length === 0) return;
    const view = body.getBoundingClientRect();
    // Too far apart to show together: show where the motion lands (the last target).
    if (Math.max(...rects.map((r) => r.bottom)) - Math.min(...rects.map((r) => r.top)) > view.height - 20) rects = [rects[rects.length - 1]!];
    // Down the card with some air; sideways only as far as is out of view.
    const shift = (lo: number, hi: number, vlo: number, vhi: number, pad: number) => {
      let d = 0;
      if (hi + pad > vhi) d = hi + pad - vhi;
      if (lo - pad - d < vlo) d = lo - pad - vlo;
      return Math.abs(d) > 1 ? d : 0;
    };
    const dx = body.scrollWidth > body.clientWidth + 2 ? shift(Math.min(...rects.map((r) => r.left)), Math.max(...rects.map((r) => r.right)), view.left, view.right, 0) : 0;
    const dy = body.scrollHeight > body.clientHeight + 2 ? shift(Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.bottom)), view.top, view.bottom, 28) : 0;
    if (dx) body.scrollBy({ left: dx, behavior: "auto" });
    if (dy) body.scrollBy({ top: dy, behavior: reducedRef.current ? "auto" : "smooth" });
  };

  /** The lesson's frame, on the steady pen's clock: it is shown as the drawing arrives, not said. */
  const playLesson = (m: MotionPlan | null, t: BoardTimes, reduced: boolean) => {
    const intro = m?.intro;
    if (!intro) return;
    const ms = t.draw;
    const lessonIntro = intro;
    const hookCount = lessonTokens(intro.hook).length;
    const analogyCount = intro.analogy ? lessonTokens(intro.analogy).length : 0;
    const f = lessonAt(lessonIntro, ms, hookCount, analogyCount, reduced);
    const key = `${intro.hook}|${intro.end}`;
    if (f.settle > 0 && f.big > 0 && settleRef.current?.key !== key && introRef.current && lineRef.current) {
      settleRef.current = { key, vector: settleVector(introRef.current, lineRef.current) };
    }
    if (f.settle <= 0 && settleRef.current?.key === key) settleRef.current = null;
    const vector = settleRef.current?.key === key ? settleRef.current.vector : null;
    applyLesson(f, { intro: introRef.current, line: lineRef.current, drawing: drawRef.current }, vector, reduced);
  };

  /** The chip of the element being said glows with each spoken word (its word marks). */
  const beatChips = (t: BoardTimes) => {
    const card = cardRef.current;
    const c = contentRef.current;
    if (!card || !c) return;
    let beat = 0;
    if (c.voiced && t.voice !== null && t.voice < BOARD_END_MS - 1 && playingRef.current) {
      const head = clipAt(c.narration, t.voice);
      const clip = head ? c.narration[head.clip] : undefined;
      if (head && clip) {
        let last: number | null = null;
        for (const mark of clip.marks) if (mark.ms <= head.ms) last = mark.ms;
        // Without word marks, a slow breath while the voice speaks.
        beat = last !== null ? Math.exp(-(head.ms - last) / 170) : 0.45 + 0.3 * Math.sin(t.voice / 260);
      }
    }
    const value = beat.toFixed(2);
    card.querySelectorAll<HTMLElement>(".tjb-chip").forEach((chip) => {
      const v = chip.classList.contains("now") ? value : "0";
      if (chip.style.getPropertyValue("--beat") !== v) chip.style.setProperty("--beat", v);
    });
  };

  /** Every element's host in the card gets its chip's colours (custom properties). */
  const paintChips = (root: Element) => {
    root.querySelectorAll<HTMLElement | SVGElement>("[data-element-id]").forEach((el) => {
      const chip = chipsRef.current.get(el.getAttribute("data-element-id") ?? "");
      if (!chip) return;
      for (const [name, value] of Object.entries(chipVars(chip))) {
        if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
      }
    });
  };

  // The pen is laid on before the first paint, so nothing flashes fully drawn.
  useLayoutEffect(() => {
    const root = drawRef.current;
    if (!root || !planRef.current) {
      layerRef.current = null;
      return;
    }
    const layer = new DrawLayer(root, planRef.current, reducedMotion);
    layerRef.current = layer;
    paintChips(root);
    layer.apply(timeRef.current(), cursorRef.current.current, hoveredRef.current);
    const box = motionBoxRef.current;
    const svg = motionSvgRef.current;
    const fx = box && svg ? new MotionLayer(root, box, svg, {
            symbols,
            fontSize: spec?.type === "figure" ? 16 : 14,
            // On the real figure the rest only fades a little (its notes must stay readable); the
            // part being said is spotlit instead: the rest of the figure under a light veil.
            restFloor: spec?.type === "figure" ? 0.85 : undefined,
            noCallouts: spec?.type === "figure",
            stage: spec?.type === "figure" ? selectionPaneRef.current : null,
          }) : null;
    motionLayerRef.current = fx;
    const resized = fx ? new ResizeObserver(() => fx.measure()) : null;
    if (box) resized?.observe(box);
    // A step view changing step mounts new elements, a figure tour moves its notes when the card
    // is resized: find the strokes (and their lengths) again before they paint. (Not `style`:
    // that is what the pen itself writes.)
    const observer = new MutationObserver(() => {
      layer.refresh();
      paintChips(root);
      fx?.measure();
      layer.apply(timeRef.current(), cursorRef.current.current, hoveredRef.current);
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["x", "y", "width", "height", "d"] });
    return () => {
      observer.disconnect();
      resized?.disconnect();
      fx?.destroy();
      if (motionLayerRef.current === fx) motionLayerRef.current = null;
    };
    // A new layer per drawing (spec); the plan changes as narration streams in (below).
  }, [spec, reducedMotion, symbols]);
  useLayoutEffect(() => {
    if (plan) layerRef.current?.setPlan(plan, reducedMotion);
  }, [plan, reducedMotion]);

  useEffect(() => {
    let frame = 0;
    const loop = () => {
      const t = timeRef.current();
      const next = cursorAt(t);
      if (!sameCursor(next, cursorRef.current)) {
        cursorRef.current = next;
        setCursor(next);
      }
      // The motion of the line being said, then the pen (which dims what the motion is not about).
      const c = contentRef.current;
      const m = motionRef.current;
      const reduced = reducedRef.current;
      const clock = m && c ? beatClock(m, t, c.voiced) : null;
      const fx = clock ? frameAt(clock.beats, clock.ms, reduced) : null;
      const layerFx = motionLayerRef.current;
      if (fx && fx.beat !== beatRef.current) {
        beatRef.current = fx.beat;
        bringIntoView(layerFx?.inView(fx) ?? []);
      } else if (!fx) beatRef.current = -1;
      layerFx?.apply(fx);
      layerRef.current?.apply(t, next.current, hoveredRef.current, layerFx?.dimmer(fx) ?? null);
      playLesson(m, t, reduced);
      beatChips(t);
      captionNow(t);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
    // cursorAt reads refs only.
  }, []);

  // ---- clicks: through to the page, except on the card and the pill ----
  const onInteractive = useRef(props.onInteractive);
  onInteractive.current = props.onInteractive;
  useEffect(() => {
    let last: boolean | null = null;
    const set = (on: boolean) => {
      if (on === last) return;
      last = on;
      onInteractive.current?.(on);
    };
    const move = (event: MouseEvent) => set(!!(event.target as Element | null)?.closest?.("[data-hit]"));
    const leave = () => set(false);
    window.addEventListener("mousemove", move);
    document.addEventListener("mouseleave", leave);
    return () => {
      window.removeEventListener("mousemove", move);
      document.removeEventListener("mouseleave", leave);
    };
  }, []);

  // ---- the card: its drawing's size, where it docks, the scale it is shown at ----
  const figure = spec?.type === "figure";
  const svgType = spec ? SVG_TYPES.has(spec.type) : false;
  const drawingKey = content && spec ? `${content.requestId}:${spec.type}:${spec.title}` : `wait:${content?.requestId ?? ""}`;
  const measureRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ key: string; size: Size } | null>(null);
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const measure = () => {
      const next = { width: Math.ceil(el.offsetWidth), height: Math.ceil(el.offsetHeight) };
      if (next.width <= 0 || next.height <= 0) return;
      setNatural((was) => {
        const kept = was?.key === drawingKey ? was.size : null;
        const size = grow(kept, next);
        return kept && size.width === kept.width && size.height === kept.height ? was : { key: drawingKey, size };
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawingKey, figure]);
  const naturalSize = natural?.key === drawingKey ? natural.size : null;
  // The room the drawing lays out in (its own px): it changes its layout to fit, never its text.
  const room = drawingRoom(selectionPane, area);
  const takeaway = useMemo(() => (spec && !figure ? takeawayParts(spec) : []), [spec, figure]);
  const want = cardWant(naturalSize, spec?.title);
  const dock: Dock = selectionPane
    ? dockCard(selectionPane, want, area)
    : { side: "inside", rect: centreBoard(area, want) };
  const card = dock.rect;
  const wire = selectionPane ? connectorPath(selectionPane, dock) : null;

  // The legibility rule, checked where it matters: the smallest text on the card, logged once per
  // drawing and whenever it gets smaller.
  const smallestRef = useRef<{ key: string; px: number } | null>(null);
  const speakingId = cursor.current;
  // A table's numbers race: the column being said, else the last one said that has bars.
  const raceRef = useRef<{ key: string; id: string } | null>(null);
  const race = useMemo(() => {
    const body = figure && spec ? (spec.body as FigureBody) : null;
    if (!body?.example) return null;
    const raced = (id: string | null) => (id ? body.callouts.find((c) => c.element_id === id && (c.bars?.length ?? 0) >= 2) : undefined);
    const now = raced(speakingId);
    const kept = raceRef.current?.key === drawingKey ? raced(raceRef.current.id) : undefined;
    const callout = now ?? kept;
    if (!callout) return null;
    raceRef.current = { key: drawingKey, id: callout.element_id };
    const label = spec!.elements.find((e) => e.id === callout.element_id)?.label ?? "";
    return { id: callout.element_id, title: label, note: body.example.note, vars: body.example.vars, bars: callout.bars ?? [] };
  }, [figure, spec, speakingId, drawingKey]);
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !spec) return;
    const timer = setTimeout(() => {
      const found = smallestText(el);
      const was = smallestRef.current;
      if (!found || (was && was.key === drawingKey && was.px <= found.px)) return;
      smallestRef.current = { key: drawingKey, px: found.px };
      console.log(`[board] smallest text ${found.px} px: "${found.text}"`);
    }, 400);
    return () => clearTimeout(timer);
  }, [spec, drawingKey, speakingId]);

  // ---- toolbar and keyboard ----
  const [bar, dispatchBar] = useReducer(reduceToolbar, initialToolbar);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!bar.inside) return;
    const timer = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(timer);
  }, [bar.inside]);
  const [question, setQuestion] = useState("");
  const busy = content ? content.status === "waiting" || content.status === "routed" || (content.status === "drawing" && !spec) : false;
  const buttons = toolbarButtons({ hasSpec: spec !== null, busy, canFollowUp: content?.canFollowUp ?? false });
  const enabled = (action: BoardAction) => buttons.find((b) => b.action === action)?.enabled ?? false;

  const act = (action: BoardAction) => {
    if (!enabled(action)) return;
    if (action === "ask") return dispatchBar({ type: bar.askOpen ? "ask-close" : "ask-open" });
    if (action === "theme") return props.onTheme();
    onIntent({ kind: action } as BoardIntent);
  };
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
      if (typing && event.key === "Escape") {
        dispatchBar({ type: "ask-close" });
        return;
      }
      if (!typing && (event.key === "c" || event.key === "C") && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        toggleCaptionsRef.current();
        return;
      }
      const action = keyAction(event.key, typing);
      if (!action) return;
      event.preventDefault();
      actRef.current(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submitAsk = () => {
    const text = question.trim();
    if (!text) return;
    onIntent({ kind: "ask", question: text });
    setQuestion("");
    dispatchBar({ type: "ask-close" });
  };

  const hover = (id: string | null) => {
    setLocalHover(id);
    onIntent({ kind: "hover", elementId: id });
  };

  // ---- in place: the outline, the scan, the source lines ----
  const working = !spec && content?.status !== "error";
  const ring = selectionPane ? clipToPane(grown(selectionPane, RING_OUT), size, 0, 0) : null;
  const scanRect = working && selectionPane ? clipToPane(selectionPane, size, 0, 0) : null;
  const marks =
    spec && selection
      ? spec.elements.flatMap((element) => {
          const chip = chips.get(element.id);
          const state = element.id === hovered || element.id === cursor.current ? "on" : cursor.seen.includes(element.id) ? "seen" : "";
          return sourceBoxesFor(element.id, spec, content?.grounding ?? [], selection).flatMap((box, i) => {
            const rect = clipToPane(physicalToPane(box, init.display, init.bounds), size, 0);
            // On a figure the tour outlines its parts: only words (labels, the caption) are marked.
            if (!rect || (figure && rect.height > 48)) return [];
            return [{ key: `${element.id}:${i}`, rect, mark: chip?.mark ?? LOGO_GRADIENT[1], state, big: rect.height > 48 }];
          });
        })
      : [];
  const currentMark = (cursor.current && chips.get(cursor.current)?.mark) || LOGO_GRADIENT[0];
  const words = cursor.words.flatMap((box) => {
    const rect = clipToPane(physicalToPane(box, init.display, init.bounds), size, 0, 0.5);
    return rect ? [rect] : [];
  });

  const lineSaid = cursor.segment !== null ? content?.script[cursor.segment] : undefined;
  const currentSegment = lineSaid?.element_id === cursor.current ? lineSaid : content?.script.find((s) => s.element_id === cursor.current);
  const note = currentSegment?.note || (cursor.current ? spec?.elements.find((e) => e.id === cursor.current)?.label : null);
  const noteChip = cursor.current ? chips.get(cursor.current) : undefined;
  const showBar = toolbarVisible(bar, now, !props.playing && spec !== null) || bar.askOpen;
  const title = spec?.title ?? content?.partialTitle ?? null;
  const bodyTop = CARD_CHROME.head;
  const bodyBottom = CARD_CHROME.foot;
  // Figures draw on the page itself; their card only holds text, shown at the usual scale.
  const zoom = figure ? TEXT_SCALE : fitZoom(naturalSize, card.height - bodyTop - bodyBottom);

  return (
    <div className="tjb" data-theme={theme}>
      <style>{boardCss(theme)}</style>
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
        <defs>
          <linearGradient id="tjb-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={LOGO_GRADIENT[0]} />
            <stop offset="0.5" stopColor={LOGO_GRADIENT[1]} />
            <stop offset="1" stopColor={LOGO_GRADIENT[2]} />
          </linearGradient>
        </defs>
      </svg>

      {/* On the user's page: marks first (under), then the outline. Nothing here takes clicks. */}
      {marks.map((m) => (
        <div
          key={m.key}
          className={`tjb-mark ${m.state}${m.big ? " big" : ""}`}
          style={{ ...place(m.rect, 1), "--m": m.mark } as CSSProperties}
        />
      ))}
      {words.map((rect, i) => (
        <div key={i} className="tjb-word" style={{ ...place(rect, 1), "--m": currentMark, opacity: i === words.length - 1 ? 1 : 0.5 } as CSSProperties} />
      ))}
      {scanRect ? <div className="tjb-scanbox" style={place(scanRect)} /> : null}
      {ring ? (
        <div className={`tjb-ringwrap${working ? " work" : ""}`} style={place(ring)} aria-hidden>
          <div className="tjb-ring" />
        </div>
      ) : null}

      {/* A figure tour is drawn on the real figure, in place. */}
      {figure && spec && content && selectionPane ? (
        <div ref={drawRef} className="tjb-draw tjb-figure" data-type="figure" key={drawingKey}>
          <FigureTour
            spec={spec}
            content={content}
            init={init}
            area={tourBounds(clipToPane(tourArea(spec, selectionPane), size, 4, 0) ?? selectionPane, area)}
            avoid={[card, pill]}
            hovered={hovered}
            onHover={hover}
          />
        </div>
      ) : null}
      {figure && spec && content && selectionPane ? (
        <div ref={motionBoxRef} className="tjm-box tjm-figure" key={`m:${drawingKey}`} aria-hidden>
          <svg ref={motionSvgRef} className="tjm" width="100%" height="100%" />
        </div>
      ) : null}

      {wire ? (
        <svg className="tjb-wire" width={size.width} height={size.height} key={`${content?.requestId}:${dock.side}`} aria-hidden>
          <defs>
            <linearGradient id="tjb-wire-grad" gradientUnits="userSpaceOnUse" x1={wire.from[0]} y1={wire.from[1]} x2={wire.to[0]} y2={wire.to[1]}>
              <stop offset="0" stopColor={LOGO_GRADIENT[0]} />
              <stop offset="0.5" stopColor={LOGO_GRADIENT[1]} />
              <stop offset="1" stopColor={LOGO_GRADIENT[2]} />
            </linearGradient>
          </defs>
          <path d={wire.d} pathLength={1} stroke="url(#tjb-wire-grad)" />
          <circle cx={wire.from[0]} cy={wire.from[1]} r={3.2} fill={LOGO_GRADIENT[0]} />
          <circle cx={wire.to[0]} cy={wire.to[1]} r={3.2} fill={LOGO_GRADIENT[2]} />
        </svg>
      ) : null}

      {/* The card. */}
      <section
        ref={cardRef}
        className="tjb-card"
        data-hit
        data-side={dock.side}
        data-speaking={cursor.status === "speaking" ? "1" : undefined}
        style={place(card)}
        aria-label={title ?? "TuJie"}
        onMouseEnter={() => dispatchBar({ type: "enter", now: Date.now() })}
        onMouseMove={() => {
          const at = Date.now();
          setNow(at);
          dispatchBar({ type: "move", now: at });
        }}
        onMouseLeave={() => dispatchBar({ type: "leave" })}
      >
        <div className="tjb-sheen" aria-hidden>
          <i />
        </div>
        <header className="tjb-head">
          <Logo size={22} />
          <div className="tjb-headtext">
            {title ? (
              <h1 key={`${content?.requestId}:${title}`} className="tjb-title write">
                {title}
              </h1>
            ) : (
              <h1 className="tjb-title" style={{ color: "var(--ink-soft)", fontWeight: 600 }}>
                TuJie
              </h1>
            )}
            <div className="tjb-underline" key={`u:${content?.requestId}:${title ?? ""}`} />
          </div>
          {content?.demo ? <span className="tjb-badge">{t(language, "boardDemo")}</span> : null}
        </header>

        {lesson && spec && !figure ? <LessonIntro key={`i:${drawingKey}:${lesson.hook}`} lesson={lesson} introRef={introRef} /> : null}

        <main className="tjb-body" style={{ top: bodyTop, bottom: bodyBottom }}>
          {/* Shown at TEXT_SCALE; a drawing too tall for the card is zoomed out a little first,
              and only past MIN_FIT_ZOOM does the card scroll. */}
          <div className="tjb-fit" style={{ zoom: zoom }}>
            <div
              ref={measureRef}
              style={svgType && spec ? { display: "grid", width: "max-content", position: "relative" } : { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", width: "max-content", maxWidth: room.width, position: "relative" }}
            >
              {lesson && spec && !figure ? <LessonLine key={`l:${drawingKey}:${lesson.hook}`} lesson={lesson} lineRef={lineRef} /> : null}
              {spec && content && !figure ? (
                <>
                  <div ref={drawRef} className="tjb-draw" data-type={spec.type} key={drawingKey}>
                    {spec.type === "flow" ? (
                      // A process is a little world of blocks, tokens running its wires.
                      <IsoFlow spec={spec} body={spec.body as FlowBody} onHover={hover} room={room} still={reducedMotion} />
                    ) : (
                      <SpecRenderer spec={spec} source={content.source} highlightedId={null} onHover={hover} focusId={cursor.current} room={room} />
                    )}
                  </div>
                  <div ref={motionBoxRef} className="tjm-box" key={`m:${drawingKey}`} aria-hidden>
                    <svg ref={motionSvgRef} className="tjm" width="100%" height="100%" />
                  </div>
                  {takeaway.length > 0 ? (
                    <p className="tjb-take" key={`t:${drawingKey}`}>
                      {takeaway.map((part, i) => {
                        const chip = part.elementId ? chips.get(part.elementId) : undefined;
                        return chip ? (
                          <span key={i} className={`tjb-chip${part.elementId === cursor.current ? " now" : ""}`} style={chipVars(chip) as CSSProperties}>
                            {part.text}
                          </span>
                        ) : (
                          <span key={i}>{part.text}</span>
                        );
                      })}
                    </p>
                  ) : null}
                </>
              ) : spec && figure ? (
                <>
                  <p className="tjb-draft" style={{ margin: 0 }}>
                    {spec.summary}
                  </p>
                  {race ? (
                    <NumbersRace
                      key={`${drawingKey}:${race.id}`}
                      title={race.title}
                      note={race.note}
                      vars={race.vars}
                      bars={race.bars}
                      language={spec.language}
                    />
                  ) : null}
                </>
              ) : content?.status === "error" ? (
                <Failed
                  language={language}
                  message={(content.failure?.message ?? "failGeneric") as MessageKey}
                  retry={content.failure?.retry ?? true}
                  detail={content.error}
                  hotkey={init.hotkey ?? "Ctrl+Shift+E"}
                  onRetry={() => onIntent({ kind: "retry" })}
                />
              ) : (
                <Waiting
                  language={language}
                  labels={content?.partialLabels ?? []}
                  drawing={content?.status === "routed" || content?.status === "drawing"}
                  hook={captions ? (content?.hook ?? null) : null}
                  caption={captions && caption?.hook ? caption.caption : null}
                  still={reducedMotion}
                />
              )}
              {content?.fallback ? (
                <button type="button" className="tjb-retry tjb-retry-small" onClick={() => onIntent({ kind: "retry" })}>
                  <RetryIcon />
                  {t(language, "retryDrawing")}
                </button>
              ) : null}
            </div>
          </div>
        </main>

        <footer className="tjb-foot" style={noteChip ? (chipVars(noteChip) as CSSProperties) : undefined}>
              {content?.fallback ? (
                <button type="button" className="tjb-retry tjb-retry-small" onClick={() => onIntent({ kind: "retry" })}>
                  <RetryIcon />
                  {t(language, "retryDrawing")}
                </button>
              ) : null}
          {captions && caption && spec ? (
            <CaptionLine key={caption.clip} caption={caption.caption} cjk={language === "zh"} still={reducedMotion} />
          ) : note ? (
            <>
              <span className="arrow">→</span>
              <span key={`${cursor.current}:${cursor.segment ?? ""}`} className="say write">
                {note}
              </span>
            </>
          ) : content?.question && !spec ? (
            <span className="q">“{content.question}”</span>
          ) : spec && cursor.status === "done" && takeaway.length === 0 ? (
            <span className="q">{spec.summary}</span>
          ) : null}
        </footer>

        <nav className={`tjb-bar${showBar ? " show" : ""}`} aria-label="TuJie card">
          {buttons
            .filter((b) => b.action !== "close" && b.action !== "panel")
            .map(({ action, enabled: on }) => (
              <ToolButton key={action} action={action} enabled={on} language={language} playing={props.playing} onClick={act} />
            ))}
        </nav>

        {bar.askOpen ? (
          <form
            className="tjb-ask"
            style={{ left: 14, right: 14, bottom: 8, height: 44 }}
            onSubmit={(event) => {
              event.preventDefault();
              submitAsk();
            }}
          >
            <input autoFocus value={question} placeholder={t(language, "askPlaceholder")} onChange={(event) => setQuestion(event.target.value)} />
            <button type="submit">{t(language, "ask")}</button>
          </form>
        ) : null}
      </section>

      <Pill
        rect={pill}
        language={language}
        hotkey={init.hotkey ?? "Ctrl+Shift+E"}
        status={cursor.status}
        canAsk={(content?.canFollowUp ?? false) && spec !== null}
        captions={captions}
        onCaptions={toggleCaptions}
        onIntent={onIntent}
        choice={content?.languageChoice}
        mic={props.mic}
        voice={content?.voice}
      />
    </div>
  );
}

/**
 * The smallest text shown on the card, on screen (px), and what it says: the legibility rule's
 * check in the running board (logged, so the dev log and the self-test show it).
 */
function smallestText(card: HTMLElement): { px: number; text: string } | null {
  let best: { px: number; text: string } | null = null;
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    const el = node.parentElement;
    // The explanation only: not the card's tools nor its "demo" badge.
    if (!text || !el || el.closest(".tjb-bar, .tjb-badge, [aria-hidden]")) continue;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const fit = el.closest<HTMLElement>(".tjb-fit");
    const zoom = fit ? Number(fit.style.zoom) || TEXT_SCALE : 1;
    const px = Math.round(parseFloat(style.fontSize) * zoom * 10) / 10;
    if (!best || px < best.px) best = { px, text: text.slice(0, 40) };
  }
  return best;
}

const CAPTIONS_KEY = "tujie.captions";

/** Captions are on unless the user turned them off (kept in the board's own storage). */
function readCaptions(): boolean {
  try {
    return globalThis.localStorage?.getItem(CAPTIONS_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeCaptions(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(CAPTIONS_KEY, on ? "on" : "off");
  } catch {
    // No storage (a test, a locked profile): the choice lasts this board only.
  }
}

function grown(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, width: rect.width + by * 2, height: rect.height + by * 2 };
}

const FIGURE_FONT = 16;

/**
 * Where a tour's notes may go. A chart has room on itself; a table is all text, and usually wide
 * and short: its notes go in a band below it, on their paper sheets, so the cells they talk
 * about stay readable.
 */
function tourArea(spec: Spec, selection: Rect): Rect {
  if ((spec.body as FigureBody).figure_kind !== "table") return grown(selection, 8);
  return { x: selection.x - 8, y: selection.y - 8, width: selection.width + 16, height: selection.height + 8 + 260 };
}

/**
 * Where a tour's notes may go on screen: the work area (the toolbar is kept off as an obstacle), a little in
 * from its edges, and the selection's own area (a selection that reaches into the band).
 */
function tourBounds(selectionArea: Rect, work: Rect): Rect {
  const inner = grown(work, -12);
  const x1 = Math.min(selectionArea.x, inner.x);
  const y1 = Math.min(selectionArea.y, inner.y);
  const x2 = Math.max(selectionArea.x + selectionArea.width, inner.x + inner.width);
  const y2 = Math.max(selectionArea.y + selectionArea.height, inner.y + inner.height);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** A figure tour: the callouts drawn over the real figure, where it is on screen. */
function FigureTour(props: {
  spec: Spec;
  content: BoardContent;
  init: BoardInit;
  /** Where the notes may go (pane px): the free screen around the selection, and the selection. */
  area: Rect;
  /** What the notes keep off (pane px): the card and the toolbar. */
  avoid: Rect[];
  hovered: string | null;
  onHover: (id: string | null) => void;
}) {
  const { spec, content, init, area } = props;
  const { width, height } = init.bounds;
  const { avoid } = props;
  const plan = useMemo(() => {
    const toPane = (box: Box) => physicalToPane(box, init.display, init.bounds);
    const { frame, parts, takeaway } = figureParts(spec, spec.body as FigureBody, content.source, content.grounding, toPane);
    if (!frame) return null;
    return planFigure({ frame: toPane(frame), bounds: area, parts, takeaway, fontSize: FIGURE_FONT, noteWidth: 250, obstacles: avoid });
  }, [spec, content.source, content.grounding, init.display, init.bounds, area, avoid]);
  if (!plan) return null;
  return (
    <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-label={spec.title}>
      <FigureSketch plan={plan} fontSize={FIGURE_FONT} highlightedId={props.hovered} onHover={props.onHover} sheets />
    </svg>
  );
}

function place(rect: Rect, pad = 0): CSSProperties {
  return { left: rect.x - pad, top: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
}

/** Before the drawing: a pen loop while TuJie reads, then each element written on as it streams in. */
/** The words being spoken: the ones said so far, the one being said popping in, the rest faint. */
function CaptionLine({ caption, cjk, big = false, still }: { caption: Caption; cjk: boolean; big?: boolean; still: boolean }) {
  return (
    <span className={`tjb-cap${big ? " big" : ""}${cjk ? " cjk" : ""}${still ? " still" : ""}`} key={caption.group} aria-live="off">
      {caption.words.map((w, i) => (
        <span key={`${caption.group}:${i}:${w.state}`} className={`w ${w.state}`}>
          {w.text}
        </span>
      ))}
    </span>
  );
}

function Waiting({
  language,
  labels,
  drawing,
  hook,
  caption,
  still,
}: {
  language: "zh" | "en";
  labels: string[];
  drawing: boolean;
  hook: string | null;
  caption: Caption | null;
  still: boolean;
}) {
  if (hook) {
    // The first sentence, big, while the drawing is built: each word lights up as it is said.
    return (
      <div className="tjb-wait hook" aria-busy>
        {caption ? (
          <CaptionLine caption={caption} cjk={language === "zh"} big still={still} />
        ) : (
          <span className={`tjb-cap big${language === "zh" ? " cjk" : ""}${still ? " still" : ""} write`}>{hook}</span>
        )}
        <span className="tjb-wait-note">
          <svg width="64" height="18" viewBox="0 0 120 34" aria-hidden>
            <path d="M6 22 C 22 4, 34 4, 40 18 S 62 32, 72 16 S 98 4, 114 18" />
          </svg>
          {t(language, "boardDrawing")}
        </span>
      </div>
    );
  }
  return (
    <div className="tjb-wait" aria-busy>
      <svg width="120" height="34" viewBox="0 0 120 34" aria-hidden>
        <path d="M6 22 C 22 4, 34 4, 40 18 S 62 32, 72 16 S 98 4, 114 18" />
      </svg>
      <span>{drawing ? t(language, "boardDrawing") : t(language, "boardReading")}</span>
      {labels.length > 0 ? (
        <ol className="tjb-draft">
          {labels.map((label, i) => (
            <li key={`${i}:${label}`} className="write">
              {label}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

const ICONS: Record<BoardAction | "play", string> = {
  "toggle-pause": "M9 6v12M15 6v12",
  play: "M8 5.5v13l10.5-6.5z",
  replay: "M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8",
  redraw: "M4.5 19.5l1-4L15.8 5.2l3 3L8.5 18.5zM13.5 7.5l3 3",
  example: "M9.5 18h5M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z",
  ask: "M5 5.5h14v10H10l-4.5 3.5V15.5H5z",
  panel: "M4 5h16v14H4zM14.5 5v14",
  theme: "M12 3.5a8.5 8.5 0 1 0 0 17zM12 3.5a8.5 8.5 0 0 1 0 17",
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
};

const LABELS: Record<BoardAction, Parameters<typeof t>[1]> = {
  "toggle-pause": "boardPause",
  replay: "boardReplay",
  redraw: "boardRedraw",
  example: "example",
  ask: "boardAsk",
  panel: "boardPanel",
  theme: "boardTheme",
  close: "boardClose",
};

function ToolButton(props: {
  action: BoardAction;
  enabled: boolean;
  language: "zh" | "en";
  playing: boolean;
  onClick: (action: BoardAction) => void;
}) {
  const { action, enabled, language, playing } = props;
  const paused = action === "toggle-pause" && !playing;
  const label = paused ? t(language, "boardPlay") : t(language, LABELS[action]);
  const icon = paused ? ICONS.play : ICONS[action];
  return (
    <button
      type="button"
      className="tjb-btn"
      title={`${label} (${KEY_HINT[action]})`}
      aria-label={label}
      aria-disabled={!enabled}
      onClick={() => props.onClick(action)}
    >
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d={icon} fill={paused ? "currentColor" : undefined} />
      </svg>
    </button>
  );
}

/** A failed explanation: one plain sentence, and either Try again or how to select again. */
function Failed(props: {
  language: Language;
  message: MessageKey;
  retry: boolean;
  detail: string | null;
  hotkey: string;
  onRetry: () => void;
}) {
  const { language, message, retry, detail, hotkey, onRetry } = props;
  return (
    <div className="tjb-failed" role="alert">
      {/* The technical detail stays out of sight: a tooltip, and the log. */}
      <p className="tjb-error" title={detail ?? undefined}>
        {t(language, message)}
      </p>
      {retry ? (
        <button type="button" className="tjb-retry" onClick={onRetry} autoFocus>
          <RetryIcon />
          {t(language, "retry")}
        </button>
      ) : (
        <p className="tjb-hint">{t(language, "selectAgain", { hotkey })}</p>
      )}
    </div>
  );
}

function RetryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" />
    </svg>
  );
}
