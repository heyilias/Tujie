// The glass board: the explanation, drawn in place over the selection.
// A pure view: everything it shows comes in as props (the board window feeds it from main and
// the panel; the browser preview feeds it from fixtures), and everything the user asks for
// goes out through `onIntent`. The one clock is `time()`, read every animation frame.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import {
  physicalToPane,
  sourceBoxesFor,
  visibleIn,
  type BoardContent,
  type BoardInit,
  type BoardIntent,
} from "@shared/board";
import type { Rect } from "@shared/geometry";
import type { Box } from "@shared/ipc/channels";
import { t } from "../i18n";
import { SpecRenderer } from "../panel/SpecView";
import { marksAt } from "../state/conductor";
import { DrawLayer } from "./draw";
import { boardLayout } from "./layout";
import { boardCss, type BoardTheme } from "./theme";
import { clipAt, currentAt, scheduleBoard, type BoardSchedule } from "./timeline";
import { KEY_HINT, initialToolbar, keyAction, reduceToolbar, toolbarButtons, toolbarVisible, type BoardAction } from "./toolbar";

export interface BoardProps {
  init: BoardInit;
  content: BoardContent | null;
  /** The board's time now (ms), read every frame. */
  time: () => number;
  playing: boolean;
  theme: BoardTheme;
  reducedMotion: boolean;
  onIntent: (intent: BoardIntent) => void;
  onTheme: () => void;
}

/** The drawing's side margins (its top and bottom come from boardLayout). */
const STAGE_SIDE = 16;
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

  const schedule = useMemo<BoardSchedule | null>(
    () =>
      spec
        ? scheduleBoard({ spec, script: content?.script ?? [], narration: content?.narration ?? [], voiced: content?.voiced ?? false })
        : null,
    [spec, content?.script, content?.narration, content?.voiced],
  );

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

  const cursorAt = (ms: number): Cursor => {
    const c = contentRef.current;
    if (!c || !schedule) return { current: null, words: [] };
    const current = currentAt(schedule, c.narration, c.voiced, ms);
    let words: Box[] = [];
    const head = c.voiced ? clipAt(c.narration, ms) : null;
    const clip = head ? c.narration[head.clip] : undefined;
    if (head && clip?.part === "read") words = marksAt({ script: c.script }, { ...clip, url: "" }, head.ms).map((m) => m.box);
    return { current, words };
  };

  // The pen is laid on before the first paint, so nothing flashes fully drawn.
  useLayoutEffect(() => {
    const root = drawRef.current;
    if (!root || !schedule) {
      layerRef.current = null;
      return;
    }
    const layer = new DrawLayer(root, schedule, reducedMotion);
    layerRef.current = layer;
    const ms = timeRef.current();
    layer.apply(ms, cursorRef.current.current, hoveredRef.current);
    // A step view changing step mounts new elements: find their strokes before they paint.
    const observer = new MutationObserver(() => {
      layer.refresh();
      layer.apply(timeRef.current(), cursorRef.current.current, hoveredRef.current);
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [schedule, reducedMotion]);

  useEffect(() => {
    let frame = 0;
    const loop = () => {
      const ms = timeRef.current();
      const next = cursorAt(ms);
      if (!sameCursor(next, cursorRef.current)) {
        cursorRef.current = next;
        setCursor(next);
      }
      layerRef.current?.apply(ms, next.current, hoveredRef.current);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
    // cursorAt reads refs and the schedule only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule]);

  // ---- fit the drawing to the stage ----
  const layout = boardLayout(size, selection ? physicalToPane(selection, init.display, init.bounds) : null);
  const stage = { width: size.width - STAGE_SIDE * 2, height: size.height - layout.stageTop - layout.stageBottom };
  const [scale, setScale] = useState(1);
  const svgType = spec ? SVG_TYPES.has(spec.type) : false;
  const readingWidth = Math.round(Math.max(320, Math.min(stage.width, 600)));
  useLayoutEffect(() => {
    const root = drawRef.current;
    if (!root) return;
    const fit = () => {
      const width = root.scrollWidth || 1;
      const height = root.scrollHeight || 1;
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, stage.width / width, stage.height / height));
      setScale((s) => (Math.abs(s - next) > 0.01 ? next : s));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    return () => observer.disconnect();
  }, [spec, stage.width, stage.height]);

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
  const sources =
    spec && sharp
      ? spec.elements.flatMap((element) =>
          sourceBoxesFor(element.id, spec, content?.grounding ?? [], selection).map((box, i) => ({
            key: `${element.id}:${i}`,
            id: element.id,
            rect: physicalToPane(box, init.display, init.bounds),
          })),
        )
      : [];
  const words = sharp ? cursor.words.map((box) => physicalToPane(box, init.display, init.bounds)).filter((r) => visibleIn(r, size)) : [];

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
          {sharp && sharpRect
            ? sources.filter((s) => visibleIn(s.rect, size)).map((s) => (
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
          {spec ? (
            <h1 key={`${content?.requestId}:${spec.title}`} className="tjb-title write">
              {spec.title}
            </h1>
          ) : null}
          {content?.demo ? <span className="tjb-badge">{t(language, "boardDemo")}</span> : null}
        </header>

        <main className="tjb-stage" style={{ top: layout.stageTop, bottom: layout.stageBottom }}>
          {spec && content ? (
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

function Waiting({ language, labels, drawing }: { language: "zh" | "en"; labels: string[]; drawing: boolean }) {
  return (
    <div className="tjb-wait" aria-busy>
      <svg width="120" height="34" viewBox="0 0 120 34" aria-hidden>
        <path d="M6 22 C 22 4, 34 4, 40 18 S 62 32, 72 16 S 98 4, 114 18" />
      </svg>
      <span>{drawing ? t(language, "boardDrawing") : t(language, "boardReading")}</span>
      {labels.length > 0 ? (
        <div className="tjb-chips">
          {labels.map((label, i) => (
            <span key={`${i}:${label}`} className="tjb-chip">
              {label}
            </span>
          ))}
        </div>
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
