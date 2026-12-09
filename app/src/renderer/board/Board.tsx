// The glass board: the explanation, drawn in place over the selection.
// A pure view: everything it shows comes in as props (the board window feeds it from main and
// the panel; the browser preview feeds it from fixtures), and everything the user asks for
// goes out through `onIntent`. The one clock is `time()`, read every animation frame.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import {
  BOARD_MARGIN,
  clipToPane,
  physicalToDip,
  physicalToPane,
  sourceBoxesFor,
  type BoardContent,
  type BoardInit,
  type BoardIntent,
} from "@shared/board";
import type { FigureBody, Spec } from "@shared/contracts";
import type { Rect } from "@shared/geometry";
import type { Box } from "@shared/ipc/channels";
import { t } from "../i18n";
import { SpecRenderer } from "../panel/SpecView";
import { FigureSketch } from "../renderers/FigureSketch";
import { figureParts, planFigure, unionRect } from "../renderers/figurePlan";
import { marksAt } from "../state/conductor";
import { DrawLayer } from "./draw";
import { STAGE_SIDE, boardLayout, fitHeight, type BoardLayout } from "./layout";
import { boardCss, type BoardTheme } from "./theme";
import { clipAt, currentOf, planBoard, type BoardPlan, type BoardTimes } from "./timeline";
import { KEY_HINT, initialToolbar, keyAction, reduceToolbar, toolbarButtons, toolbarVisible, type BoardAction } from "./toolbar";

export interface BoardProps {
  init: BoardInit;
  content: BoardContent | null;
  /** The board's times now (the steady pen's, and the voice's once it plays), read every frame. */
  time: () => BoardTimes;
  playing: boolean;
  theme: BoardTheme;
  reducedMotion: boolean;
  onIntent: (intent: BoardIntent) => void;
  onTheme: () => void;
}

const MAX_SCALE = 1.6;
const MIN_SCALE = 0.42;
/** Types drawn as one SVG keep their own width; the others are laid out at a reading width. */
const SVG_TYPES = new Set(["flow", "concept_map", "formula"]);

interface Cursor {
  current: string | null;
  /** Word boxes lit by the voice (physical px); the last is being spoken. */
  words: Box[];
}

const sameCursor = (a: Cursor, b: Cursor) =>
  a.current === b.current && a.words.length === b.words.length && a.words.every((w, i) => w.join() === b.words[i]!.join());

export function Board(props: BoardProps) {
  const { init, content, theme, reducedMotion, onIntent } = props;
  const spec = content?.spec ?? null;
  const language = content?.uiLanguage ?? spec?.language ?? "en";
  const size = { width: init.bounds.width, height: init.bounds.height };
  const selection = init.selection ?? (content?.source?.screen_rect as Box | undefined) ?? null;

  const plan = useMemo<BoardPlan | null>(
    () =>
      spec
        ? planBoard({ spec, script: content?.script ?? [], narration: content?.narration ?? [], voiced: content?.voiced ?? false })
        : null,
    [spec, content?.script, content?.narration, content?.voiced],
  );
  const planRef = useRef(plan);
  planRef.current = plan;

  // ---- the clock → the cursor (what is being said) and the pen (what is drawn) ----
  const [cursor, setCursor] = useState<Cursor>({ current: null, words: [] });
  const cursorRef = useRef(cursor);
  const [localHover, setLocalHover] = useState<string | null>(null);
  const hovered = localHover ?? content?.hoveredId ?? null;
  const hoveredRef = useRef(hovered);
  hoveredRef.current = hovered;
  const drawRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<DrawLayer | null>(null);
  const timeRef = useRef(props.time);
  timeRef.current = props.time;
  const contentRef = useRef(content);
  contentRef.current = content;

  const cursorAt = (t: BoardTimes): Cursor => {
    const c = contentRef.current;
    const p = planRef.current;
    if (!c || !p) return { current: null, words: [] };
    const current = currentOf(p, c.narration, t);
    let words: Box[] = [];
    // Word marks follow the voice only.
    const head = c.voiced && t.voice !== null ? clipAt(c.narration, t.voice) : null;
    const clip = head ? c.narration[head.clip] : undefined;
    if (head && clip?.part === "read") words = marksAt({ script: c.script }, { ...clip, url: "" }, head.ms).map((m) => m.box);
    return { current, words };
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
    layer.apply(timeRef.current(), cursorRef.current.current, hoveredRef.current);
    // A step view changing step mounts new elements, a figure tour moves its notes when the board
    // is resized: find the strokes (and their lengths) again before they paint. (Not `style`:
    // that is what the pen itself writes.)
    const observer = new MutationObserver(() => {
      layer.refresh();
      layer.apply(timeRef.current(), cursorRef.current.current, hoveredRef.current);
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["x", "y", "width", "height", "d"] });
    return () => observer.disconnect();
    // A new layer per drawing (spec); the plan changes as narration streams in (below).
  }, [spec, reducedMotion]);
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
      layerRef.current?.apply(t, next.current, hoveredRef.current);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
    // cursorAt reads refs only.
  }, []);

  // ---- fit the drawing to the stage, and the board to the drawing ----
  const selectionPane = selection ? physicalToPane(selection, init.display, init.bounds) : null;
  const layout = boardLayout(size, selectionPane);
  const stage = { width: size.width - STAGE_SIDE * 2, height: size.height - layout.stageTop - layout.stageBottom };
  const [scale, setScale] = useState(1);
  const figure = spec?.type === "figure";
  const svgType = spec ? SVG_TYPES.has(spec.type) : false;
  const readingWidth = Math.round(Math.max(320, Math.min(stage.width, 600)));
  const drawingKey = content && spec ? `${content.requestId}:${spec.type}:${spec.title}` : "";
  // The board's size follows its drawing: once per drawing, then only growing (a step view's
  // steps differ in height; it must not bounce). Read through a ref by the observers below.
  const fitted = useRef<{ key: string; height: number } | null>(null);
  const fitInput = useRef({ size, selectionPane, bounds: init.bounds, key: drawingKey, onIntent });
  fitInput.current = { size, selectionPane, bounds: init.bounds, key: drawingKey, onIntent };
  useLayoutEffect(() => {
    const root = drawRef.current;
    if (!root || figure) return;
    const fit = () => {
      const width = root.scrollWidth || 1;
      const height = root.scrollHeight || 1;
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, stage.width / width, stage.height / height));
      setScale((s) => (Math.abs(s - next) > 0.01 ? next : s));
      const input = fitInput.current;
      const want = fitHeight(input.size, input.selectionPane, { width, height });
      const last = fitted.current?.key === input.key ? fitted.current : null;
      if (want === null || (last && want <= last.height + 6)) return;
      fitted.current = { key: input.key, height: want };
      if (Math.abs(want - input.size.height) > 6) input.onIntent({ kind: "fit", bounds: { ...input.bounds, height: want } });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    return () => observer.disconnect();
  }, [spec, figure, stage.width, stage.height]);

  // A figure tour is drawn over the real figure: the board grows around it, for the notes.
  useEffect(() => {
    if (!figure || !spec || !content || fitted.current?.key === drawingKey) return;
    fitted.current = { key: drawingKey, height: 0 };
    const want = figureBounds(spec, content, init);
    const now = init.bounds;
    if (want && [want.x - now.x, want.y - now.y, want.width - now.width, want.height - now.height].some((d) => Math.abs(d) > 4)) {
      onIntent({ kind: "fit", bounds: want });
    }
    // Once per drawing: after that the board is the user's to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [figure, drawingKey]);

  // ---- toolbar and keyboard ----
  const [bar, dispatchBar] = useReducer(reduceToolbar, initialToolbar);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!bar.inside) return;
    const timer = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(timer);
  }, [bar.inside]);
  const [question, setQuestion] = useState("");
  const busy = content ? content.status === "waiting" || content.status === "routed" || content.status === "drawing" && !spec : false;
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
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (typing && event.key === "Escape") {
        dispatchBar({ type: "ask-close" });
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

  // ---- source words glowing through the glass ----
  const sharp = init.backdrop.sharp;
  const sharpRect = sharp ? physicalToPane(sharp.box, init.display, init.bounds) : null;
  const glowing = new Set([cursor.current, hovered].filter((id): id is string => !!id));
  // Each element's source boxes (line boxes, a cell, a part of a figure), cut to the glass.
  const sources =
    spec && sharp
      ? spec.elements.flatMap((element) =>
          sourceBoxesFor(element.id, spec, content?.grounding ?? [], selection).flatMap((box, i) => {
            const rect = clipToPane(physicalToPane(box, init.display, init.bounds), size);
            // On a figure the tour outlines its parts: only words (labels, the caption) glow.
            if (!rect || (figure && rect.height > 48)) return [];
            return [{ key: `${element.id}:${i}`, id: element.id, rect }];
          }),
        )
      : [];
  const words = sharp
    ? cursor.words.flatMap((box) => {
        const rect = clipToPane(physicalToPane(box, init.display, init.bounds), size, 2, 0.5);
        return rect ? [rect] : [];
      })
    : [];
  // A figure shows through the glass sharp: the tour is drawn on the real thing.
  const figureRegion =
    figure && spec && content?.source
      ? (content.source.regions.find((r) => r.id === (spec.body as FigureBody).region)?.box as Box | undefined)
      : undefined;
  const figureRect = figureRegion && sharp ? clipToPane(physicalToPane(figureRegion, init.display, init.bounds), size, 2, 0) : null;
  // Until the drawing comes, the selection shows through the glass being read: the moment the
  // box is drawn, the user sees TuJie at work on exactly that region.
  const reading = !spec && content?.status !== "error";
  const readingRect = reading && selectionPane ? clipToPane(selectionPane, size, 4, 0) : null;

  const currentSegment = content?.script.find((s) => s.element_id === cursor.current);
  const note = currentSegment?.note || (cursor.current ? spec?.elements.find((e) => e.id === cursor.current)?.label : null);
  const showBar = toolbarVisible(bar, now, !props.playing && spec !== null) || bar.askOpen;

  return (
    <div
      className={`tjb tjb-${theme}`}
      onMouseEnter={() => dispatchBar({ type: "enter", now: Date.now() })}
      onMouseMove={() => {
        const at = Date.now();
        setNow(at);
        dispatchBar({ type: "move", now: at });
      }}
      onMouseLeave={() => dispatchBar({ type: "leave" })}
    >
      <style>{boardCss(theme)}</style>
      <div className="tjb-pane">
        <Backdrop init={init} />
        <div className="tjb-glow" aria-hidden>
          {sharp && sharpRect && readingRect ? <SourceLine rect={readingRect} image={sharpRect} url={sharp.url} className="reading" /> : null}
          {sharp && sharpRect && figureRect ? <SourceLine rect={figureRect} image={sharpRect} url={sharp.url} className="fig" /> : null}
          {sharp && sharpRect
            ? sources.map((s) => (
                <SourceLine key={s.key} rect={s.rect} image={sharpRect} url={sharp.url} className={s.id === hovered ? "hover" : glowing.has(s.id) ? "on" : ""} />
              ))
            : null}
          {words.map((rect, i) => (
            <div
              key={i}
              className="tjb-word"
              style={{ ...place(rect, 2), opacity: i === words.length - 1 ? 1 : 0.45 }}
            />
          ))}
        </div>

        <div className="tjb-head-drag" />
        <header className="tjb-head" style={{ paddingTop: layout.headTop }}>
          {spec || content?.partialTitle ? (
            <h1 key={`${content?.requestId}:${spec?.title ?? content?.partialTitle}`} className="tjb-title write">
              {spec?.title ?? content?.partialTitle}
            </h1>
          ) : null}
          {content?.demo ? <span className="tjb-badge">{t(language, "boardDemo")}</span> : null}
        </header>

        {figure && spec && content ? (
          <div ref={drawRef} className="tjb-draw tjb-figure" data-type="figure" key={drawingKey}>
            <FigureTour spec={spec} content={content} init={init} layout={layout} hovered={hovered} onHover={hover} />
          </div>
        ) : null}
        <main className="tjb-stage" style={{ top: layout.stageTop, bottom: layout.stageBottom }}>
          {figure ? null : spec && content ? (
            <div className="tjb-fit" style={{ transform: `scale(${scale.toFixed(3)})` }}>
              <div
                ref={drawRef}
                className="tjb-draw"
                data-type={spec.type}
                style={svgType ? { width: "max-content" } : { width: "max-content", maxWidth: readingWidth }}
                key={`${content.requestId}:${spec.type}:${spec.title}`}
              >
                <SpecRenderer spec={spec} source={content.source} highlightedId={null} onHover={hover} focusId={cursor.current} />
              </div>
            </div>
          ) : content?.status === "error" ? (
            <p className="tjb-error" role="alert">
              {t(language, "error")}: {content.error}
            </p>
          ) : (
            <Waiting language={language} labels={content?.partialLabels ?? []} drawing={content?.status === "routed" || content?.status === "drawing"} />
          )}
        </main>

        <footer className="tjb-note" style={{ bottom: layout.noteBottom }}>
          {note ? (
            <span key={cursor.current} className="write" style={{ display: "inline-block" }}>
              {note}
            </span>
          ) : content?.question && !spec ? (
            <span className="q">“{content.question}”</span>
          ) : spec && !props.playing ? (
            <span className="q">{spec.summary}</span>
          ) : null}
        </footer>

        <nav className={`tjb-bar${showBar ? " show" : ""}`} aria-label="TuJie board">
          {buttons.map(({ action, enabled: on }) =>
            action === "panel" ? (
              <span key="sep" style={{ display: "contents" }}>
                <span className="tjb-sep" />
                <ToolButton action={action} enabled={on} language={language} playing={props.playing} onClick={act} />
              </span>
            ) : (
              <ToolButton key={action} action={action} enabled={on} language={language} playing={props.playing} onClick={act} />
            ),
          )}
        </nav>

        {bar.askOpen ? (
          <form
            className="tjb-ask"
            onSubmit={(event) => {
              event.preventDefault();
              submitAsk();
            }}
          >
            <input
              autoFocus
              value={question}
              placeholder={t(language, "askPlaceholder")}
              onChange={(event) => setQuestion(event.target.value)}
            />
            <button type="submit">{t(language, "ask")}</button>
          </form>
        ) : null}

        <div className="tjb-edge t" />
        <div className="tjb-edge b" />
        <div className="tjb-edge l" />
        <div className="tjb-edge r" />
        <div className="tjb-rim" />
      </div>
    </div>
  );
}

/** Room the board grows by around a figure: notes beside it, the title over it, the takeaway under it. */
const FIGURE_ROOM = { side: 200, top: 58, below: 112 };
const FIGURE_FONT = 16;

/** The board a figure tour wants (DIP): the figure and room around it, still over the selection. */
function figureBounds(spec: Spec, content: BoardContent, init: BoardInit): Rect | null {
  const region = content.source?.regions.find((r) => r.id === (spec.body as FigureBody).region)?.box as Box | undefined;
  if (!region) return null;
  const f = physicalToDip(region, init.display);
  const want = { x: f.x - FIGURE_ROOM.side, y: f.y - FIGURE_ROOM.top, width: f.width + FIGURE_ROOM.side * 2, height: f.height + FIGURE_ROOM.top + FIGURE_ROOM.below };
  if (!init.selection) return want;
  const s = physicalToDip(init.selection, init.display);
  const m = BOARD_MARGIN;
  return unionRect([want, { x: s.x - m, y: s.y - m, width: s.width + m * 2, height: s.height + m * 2 }]);
}

/** A figure tour on the board: the callouts drawn over the real figure, where it is on screen. */
function FigureTour(props: {
  spec: Spec;
  content: BoardContent;
  init: BoardInit;
  layout: BoardLayout;
  hovered: string | null;
  onHover: (id: string | null) => void;
}) {
  const { spec, content, init, layout } = props;
  const { width, height } = init.bounds;
  const plan = useMemo(() => {
    const toPane = (box: Box) => physicalToPane(box, init.display, init.bounds);
    const { frame, parts, takeaway } = figureParts(spec, spec.body as FigureBody, content.source, content.grounding, toPane);
    if (!frame) return null;
    const top = layout.headTop + 36;
    const bounds = { x: 12, y: top, width: width - 24, height: height - top - 42 };
    return planFigure({ frame: toPane(frame), bounds, parts, takeaway, fontSize: FIGURE_FONT, noteWidth: 190 });
  }, [spec, content.source, content.grounding, init.display, init.bounds, layout.headTop, width, height]);
  if (!plan) return null;
  return (
    <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-label={spec.title}>
      <FigureSketch plan={plan} fontSize={FIGURE_FONT} highlightedId={props.hovered} onHover={props.onHover} />
    </svg>
  );
}

function place(rect: Rect, pad = 0): CSSProperties {
  return { left: rect.x - pad, top: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
}

/** What is under the glass: the frozen screen, blurred and tinted, with a whisper of grain. */
function Backdrop({ init }: { init: BoardInit }) {
  const { backdrop, display, bounds } = init;
  // The blur layer overhangs the pane by 48 px so its edges stay dense.
  const blurRect = backdrop.blur ? physicalToPane(backdrop.blur.box, display, bounds) : null;
  return (
    <div className="tjb-under" style={{ "--paper": backdrop.paper } as CSSProperties} aria-hidden>
      <div className="tjb-blur">
        {backdrop.blur && blurRect ? (
          <img
            alt=""
            src={backdrop.blur.url}
            draggable={false}
            style={{ left: blurRect.x + 48, top: blurRect.y + 48, width: blurRect.width, height: blurRect.height }}
          />
        ) : null}
        {backdrop.pageText ? (
          <div className="tjb-pagetext" style={{ left: 48, top: 48, width: bounds.width, height: bounds.height }}>
            {backdrop.pageText}
          </div>
        ) : null}
      </div>
      <div className="tjb-tint" />
      <div className="tjb-grain" />
    </div>
  );
}

/** One source line, cut sharp from the screenshot and lit: it glows through the frosted glass. */
function SourceLine({ rect, image, url, className }: { rect: Rect; image: Rect; url: string; className: string }) {
  const pad = 3;
  return (
    <div
      className={`tjb-src ${className}${rect.height > 48 ? " big" : ""}`}
      style={{
        ...place(rect, pad),
        backgroundImage: `url("${url}")`,
        backgroundSize: `${image.width}px ${image.height}px`,
        backgroundPosition: `${image.x - rect.x + pad}px ${image.y - rect.y + pad}px`,
      }}
    />
  );
}

/** Before the drawing: a pen loop while TuJie reads, then each element written on as it streams in. */
function Waiting({ language, labels, drawing }: { language: "zh" | "en"; labels: string[]; drawing: boolean }) {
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
  example: "M9.5 18h5M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z",
  ask: "M5 5.5h14v10H10l-4.5 3.5V15.5H5z",
  panel: "M4 5h16v14H4zM14.5 5v14",
  theme: "M12 3.5a8.5 8.5 0 1 0 0 17zM12 3.5a8.5 8.5 0 0 1 0 17",
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
};

const LABELS: Record<BoardAction, Parameters<typeof t>[1]> = {
  "toggle-pause": "boardPause",
  replay: "boardReplay",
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
