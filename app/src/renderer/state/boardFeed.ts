// What the panel (the controller) streams to the board: the answer as BoardContent, and the
// one clock. Pure, so the hand-off is tested without windows.
import type { BoardClock, BoardContent } from "@shared/board";
import type { UiLanguage } from "@shared/ipc/channels";
import { describeFailure, isFallbackCard } from "./friendlyError";
import type { PanelState } from "./panelState";

export interface FeedOptions {
  uiLanguage: UiLanguage | null;
  voiced: boolean;
  hoveredId: string | null;
  demo: boolean;
  /** navigator.onLine (true when unknown). */
  online?: boolean;
  /** The bar's language choice (Auto when not given). */
  languageChoice?: "auto" | "zh" | "en";
  /** Asking by voice (absent: idle, nothing heard). */
  voice?: BoardContent["voice"];
}

/** True when the voice conducts the drawing: voice is on and this answer has (or will have) one. */
export function isVoiced(state: Pick<PanelState, "status" | "narration">, voiceOn: boolean): boolean {
  return voiceOn && !(state.status === "done" && state.narration.length === 0);
}

export function boardContentOf(state: PanelState, options: FeedOptions): BoardContent {
  return {
    requestId: state.requestId,
    status: state.status,
    // The board speaks the explanation's language; before there is one, the app's (English by default).
    uiLanguage: state.spec?.language ?? state.language ?? options.uiLanguage ?? "en",
    spec: state.spec,
    languageChoice: options.languageChoice ?? "auto",
    partialTitle: typeof state.partialSpec?.title === "string" ? state.partialSpec.title : null,
    partialLabels: (state.partialSpec?.elements ?? []).map((e) => e?.label).filter((l): l is string => typeof l === "string"),
    source: state.source,
    grounding: state.grounding,
    script: state.script,
    lesson: state.lesson ?? null,
    hook: state.hook,
    narration: state.narration.map(({ elementId, durationMs, part, marks, text }) => ({ elementId, durationMs, part, marks, text })),
    voiced: options.voiced,
    hoveredId: options.hoveredId,
    question: state.question,
    error: state.error?.message ?? null,
    failure:
      state.status === "error" && state.error
        ? describeFailure(state.error.code, state.error.message, options.online ?? true)
        : null,
    fallback: state.status === "done" && isFallbackCard(state.spec),
    demo: options.demo,
    canFollowUp: state.requestId !== null && !state.requestId.startsWith("demo-"),
    ...(options.voice ? { voice: options.voice } : {}),
  };
}

/** The board's time once the narration is over: everything drawn. (Infinity is not JSON.) */
export const BOARD_END_MS = 1e9;

export interface ClockInput {
  now: number;
  /** The steady pen for the drawing on screen (null before there is one). */
  steady: { ms: number; end: number; paused: boolean } | null;
  /** The voice conducts this answer (it is on, and the answer has or will have narration). */
  voiced: boolean;
  /** The narration's playhead (board ms) once audio has played; null before the first clip. */
  voice: { ms: number; playing: boolean } | null;
  /** The narration has played to its end. */
  ended: boolean;
}

/**
 * The board's clock. The pen never waits for the voice: it runs on the steady clock from the
 * moment the drawing arrives (live, the first audio is 10+ s behind it), and the voice's playhead
 * rides along once audio plays; the board draws each element as far as the faster of the two.
 */
export function boardClockOf(input: ClockInput): BoardClock {
  const { steady } = input;
  const drawing = !!steady && !steady.paused && steady.ms < steady.end;
  let ms = steady ? Math.min(steady.ms, steady.end) : 0;
  let voice = input.voiced ? input.voice : null;
  if (input.voiced && input.ended) {
    // The narration is over: everything drawn, nothing spoken.
    ms = steady?.end ?? ms;
    voice = { ms: BOARD_END_MS, playing: false };
  }
  return { ms, playing: drawing && !(input.voiced && input.ended), at: input.now, voice };
}

/** Is a new clock worth sending? Always while it runs (it corrects drift); else on a change. */
export function clockChanged(previous: BoardClock | null, next: BoardClock): boolean {
  if (!previous) return true;
  if (next.playing || next.voice?.playing) return true;
  if (next.mic || previous.mic) return true; // the listening waveform moves every frame
  return (
    previous.playing !== next.playing ||
    Math.abs(previous.ms - next.ms) > 1 ||
    (previous.voice === null) !== (next.voice === null) ||
    Math.abs((previous.voice?.ms ?? 0) - (next.voice?.ms ?? 0)) > 1
  );
}
