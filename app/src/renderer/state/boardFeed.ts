// What the panel (the controller) streams to the board: the answer as BoardContent, and the
// one clock. Pure, so the hand-off is tested without windows.
import type { BoardClock, BoardContent } from "@shared/board";
import type { UiLanguage } from "@shared/ipc/channels";
import type { PanelState } from "./panelState";

export interface FeedOptions {
  uiLanguage: UiLanguage | null;
  voiced: boolean;
  hoveredId: string | null;
  demo: boolean;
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
    partialLabels: (state.partialSpec?.elements ?? []).map((e) => e?.label).filter((l): l is string => typeof l === "string"),
    source: state.source,
    grounding: state.grounding,
    script: state.script,
    narration: state.narration.map(({ elementId, durationMs, part, marks }) => ({ elementId, durationMs, part, marks })),
    voiced: options.voiced,
    hoveredId: options.hoveredId,
    question: state.question,
    error: state.error?.message ?? null,
    demo: options.demo,
    canFollowUp: state.requestId !== null && !state.requestId.startsWith("demo-"),
  };
}

/** The board's time once the narration is over: everything drawn. (Infinity is not JSON.) */
export const BOARD_END_MS = 1e9;

/** Is a new clock worth sending? Always while it runs (it corrects drift); else on a change. */
export function clockChanged(previous: BoardClock | null, next: BoardClock): boolean {
  if (!previous) return true;
  if (next.playing) return true;
  return previous.playing !== next.playing || Math.abs(previous.ms - next.ms) > 1;
}
