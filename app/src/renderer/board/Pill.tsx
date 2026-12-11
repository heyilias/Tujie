// The command pill at the bottom of the screen while an explanation is on: the TuJie mark, what
// TuJie is doing (reading, drawing, a waveform while it speaks), and the controls: ask (mic),
// the voice (speaker: pause, resume, replay), captions on or off (CC), the language (Auto follows
// the question; 中 or EN re-explains in it), the details panel, and close.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { BoardIntent } from "@shared/board";
import type { Rect } from "@shared/geometry";
import { t } from "../i18n";
import { LOGO_GRADIENT, Logo } from "./Logo";

export type PillStatus = "reading" | "drawing" | "speaking" | "paused" | "done" | "error";

export interface PillProps {
  rect: Rect;
  language: "zh" | "en";
  hotkey: string;
  status: PillStatus;
  canAsk: boolean;
  /** The spoken words are shown on the card (CC). */
  captions: boolean;
  onCaptions: () => void;
  onIntent: (intent: BoardIntent) => void;
  /** The app's language choice, so the lit button matches what new selections use. */
  choice?: "auto" | "zh" | "en";
  /** While a question is being recorded: the voice's level per bar (0..1), read every frame. */
  mic?: () => number[] | null;
}

/** A bar's height while listening, as a share of the full height: never quite flat. */
const MIC_FLOOR = 0.12;

/**
 * Watches the microphone's levels every frame: true while a question is being recorded, and the
 * bars (by ref) follow the voice, rising fast and falling slowly so speech reads smoothly.
 */
function useListening(mic: (() => number[] | null) | undefined) {
  const [listening, setListening] = useState(false);
  const bars = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    if (!mic) return;
    const heights = new Array<number>(BARS).fill(MIC_FLOOR);
    let on = false;
    let frame = 0;
    const tick = () => {
      const levels = mic();
      if (!!levels !== on) {
        on = !!levels;
        setListening(on);
      }
      if (levels) {
        for (let i = 0; i < BARS; i++) {
          const target = Math.max(MIC_FLOOR, levels[i] ?? 0);
          const now = heights[i]!;
          heights[i] = now + (target - now) * (target > now ? 0.55 : 0.15);
          bars.current[i]?.style.setProperty("transform", `scaleY(${heights[i]!.toFixed(3)})`);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [mic]);
  return { listening, bars };
}

const BARS = 30;
/** Bar heights (px) of the waveform: a fixed, speech-like contour. */
const HEIGHTS = Array.from({ length: BARS }, (_, i) => Math.round(7 + 15 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.43))));

/** The gradient's colour at `f` (0..1): blue → violet → magenta. */
function gradientAt(f: number): string {
  const hex = (h: string) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const [a, b] = f < 0.5 ? [hex(LOGO_GRADIENT[0]), hex(LOGO_GRADIENT[1])] : [hex(LOGO_GRADIENT[1]), hex(LOGO_GRADIENT[2])];
  const k = f < 0.5 ? f * 2 : (f - 0.5) * 2;
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * k)).join(", ")})`;
}

const ICON = {
  mic: "M12 4a2.6 2.6 0 0 1 2.6 2.6v5a2.6 2.6 0 0 1-5.2 0v-5A2.6 2.6 0 0 1 12 4zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3",
  speaker: "M4.5 9.5h3l4-3.5v12l-4-3.5h-3zM15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11",
  muted: "M4.5 9.5h3l4-3.5v12l-4-3.5h-3zM15.5 9.5l5 5M20.5 9.5l-5 5",
  replay: "M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.8h3.8",
  panel: "M4 5h16v14H4zM14.5 5v14",
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  globe: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5z",
};

const LANGUAGES = [
  { value: "auto", label: null },
  { value: "zh", label: "中" },
  { value: "en", label: "EN" },
] as const;

/** The CC mark: a rounded screen with "CC" in it, struck through when captions are off. */
function CcIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="5.5" width="18" height="13" rx="3" />
      <text x="12" y="15.2" textAnchor="middle" className="tjb-cc-text">
        CC
      </text>
      {on ? null : <path d="M4 20L20 4" />}
    </svg>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function Pill(props: PillProps) {
  const { rect, language, status, onIntent } = props;
  const { listening, bars } = useListening(props.mic);
  const [askOpen, setAskOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [choice, setChoice] = useState<"auto" | "zh" | "en">(props.choice ?? "auto");
  useEffect(() => {
    if (props.choice) setChoice(props.choice);
  }, [props.choice]);

  const speaker = () => {
    if (status === "speaking" || status === "paused") onIntent({ kind: "toggle-pause" });
    else if (status === "done") onIntent({ kind: "replay" });
  };
  const submit = () => {
    const text = question.trim();
    if (!text) return;
    onIntent({ kind: "ask", question: text });
    setQuestion("");
    setAskOpen(false);
  };

  const text =
    status === "reading"
      ? t(language, "pillReading")
      : status === "drawing"
        ? t(language, "pillDrawing")
        : status === "error"
          ? t(language, "pillError")
          : status === "paused"
            ? t(language, "pillPaused")
            : null;
  const wave = status === "speaking" || status === "done" || status === "paused";
  const place: CSSProperties = { left: rect.x, top: rect.y, width: rect.width, height: rect.height };

  return (
    <>
      <div className="tjb-pill" style={place} data-hit role="toolbar" aria-label="TuJie">
        <Logo size={26} title="TuJie" />
        {listening ? (
          <div className="tjb-wave listen" role="status" aria-label={t(language, "listening")}>
            {HEIGHTS.map((_, i) => (
              <i
                key={i}
                ref={(el) => {
                  bars.current[i] = el;
                }}
                style={{ background: gradientAt(i / (BARS - 1)) }}
              />
            ))}
          </div>
        ) : wave && !text ? (
          <div className={`tjb-wave${status === "speaking" ? " on" : ""}`} aria-hidden>
            {HEIGHTS.map((h, i) => (
              <i
                key={i}
                style={{ background: gradientAt(i / (BARS - 1)), "--h": `${h}px`, animationDelay: `${(i % 7) * -0.13}s` } as CSSProperties}
              />
            ))}
          </div>
        ) : (
          <span className="tjb-pill-text">{text ?? <span className="dim">{t(language, "pillHint", { hotkey: props.hotkey })}</span>}</span>
        )}
        <button
          type="button"
          className="tjb-pbtn"
          title={t(language, "pillMic")}
          aria-label={t(language, "pillMic")}
          aria-pressed={askOpen || listening}
          aria-disabled={!props.canAsk}
          onClick={() => props.canAsk && setAskOpen((open) => !open)}
        >
          <Icon d={ICON.mic} />
        </button>
        <button type="button" className="tjb-pbtn" title={t(language, "pillSpeaker")} aria-label={t(language, "pillSpeaker")} onClick={speaker}>
          <Icon d={status === "paused" ? ICON.muted : status === "done" ? ICON.replay : ICON.speaker} />
        </button>
        <button
          type="button"
          className="tjb-pbtn"
          title={t(language, props.captions ? "pillCaptionsHide" : "pillCaptionsShow")}
          aria-label={t(language, "pillCaptions")}
          aria-pressed={props.captions}
          onClick={props.onCaptions}
        >
          <CcIcon on={props.captions} />
        </button>
        <div className="tjb-langs" role="radiogroup" aria-label={t(language, "pillLanguage")} title={t(language, "pillLanguageHint")}>
          <Icon d={ICON.globe} />
          {LANGUAGES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={choice === option.value}
              className="tjb-langopt"
              onClick={() => {
                if (choice === option.value) return;
                setChoice(option.value);
                onIntent({ kind: "language", language: option.value });
              }}
            >
              {option.label ?? t(language, "pillAuto")}
            </button>
          ))}
        </div>
        <button type="button" className="tjb-pbtn" title={t(language, "boardPanel")} aria-label={t(language, "boardPanel")} onClick={() => onIntent({ kind: "panel" })}>
          <Icon d={ICON.panel} />
        </button>
        <button type="button" className="tjb-pbtn" title={`${t(language, "boardClose")} (Esc)`} aria-label={t(language, "boardClose")} onClick={() => onIntent({ kind: "close" })}>
          <Icon d={ICON.close} />
        </button>
      </div>
      {askOpen ? (
        <form
          className="tjb-ask"
          data-hit
          style={{ left: rect.x + 40, width: rect.width - 80, top: rect.y - 54, height: 44 }}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <input autoFocus value={question} placeholder={t(language, "askPlaceholder")} onChange={(event) => setQuestion(event.target.value)} />
          <button
            type="button"
            className="tjb-pbtn"
            style={{ width: 30, height: 30 }}
            title={t(language, "pillMic")}
            aria-label={t(language, "pillMic")}
            onClick={() => onIntent({ kind: "mic" })}
          >
            <Icon d={ICON.mic} />
          </button>
          <button type="submit">{t(language, "ask")}</button>
        </form>
      ) : null}
    </>
  );
}
