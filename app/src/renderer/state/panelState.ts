// Reducer pattern: the panel's whole state is a pure function of the events it received.
// That makes UI behaviour replayable from recorded event logs (see tests/reducer.test.ts).
import type {
  GroundingResult,
  Language,
  Lesson,
  ScriptSegment,
  Source,
  Spec,
  StreamEvent,
  TraceEvent,
  VisualTypeName,
  WordMark,
} from "@shared/contracts";

export type PanelStatus = "idle" | "waiting" | "routed" | "drawing" | "done" | "error";

export interface NarrationClip {
  elementId: string;
  url: string;
  durationMs: number;
  /** With a script: the source words read aloud, or their explanation. */
  part: "read" | "say" | null;
  /** When each word starts in the clip (Windows voices report it). */
  marks: WordMark[];
  /** The words spoken (the marks point into it), for the captions; "" or absent when unknown. */
  text?: string;
}

/** The element id of the hook's clip: it opens the narration, before any element. */
export const HOOK_CLIP = "hook";

export interface PanelState {
  status: PanelStatus;
  requestId: string | null;
  visualType: VisualTypeName | null;
  language: Language | null;
  partialSpec: Partial<Spec> | null;
  spec: Spec | null;
  source: Source | null;
  grounding: GroundingResult[];
  narration: NarrationClip[];
  /** What to read aloud, say and write on the glass for each element, in narration order. */
  script: ScriptSegment[];
  /** The intuition and analogy said before the first beat (null until the script brings one). */
  lesson: Lesson | null;
  /** The first sentence, shown and said while the drawing is built (null until it is written). */
  hook: string | null;
  trace: TraceEvent[];
  totalMs: number | null;
  totalCostCny: number | null;
  /** The follow-up question being answered, if any. */
  question: string | null;
  error: { code: string; message: string; fallback: string | null } | null;
}

/** Events created by the app itself (not by the agent). */
export type LocalAction =
  | { event: "local_request_started" }
  | { event: "local_followup_started"; question: string | null }
  | { event: "local_failed"; message: string };

export type PanelAction = StreamEvent | LocalAction;

export const initialPanelState: PanelState = {
  status: "idle",
  requestId: null,
  visualType: null,
  language: null,
  partialSpec: null,
  spec: null,
  source: null,
  grounding: [],
  narration: [],
  script: [],
  lesson: null,
  hook: null,
  trace: [],
  totalMs: null,
  totalCostCny: null,
  question: null,
  error: null,
};

export function reducePanel(state: PanelState, action: PanelAction): PanelState {
  switch (action.event) {
    case "local_request_started":
      return { ...initialPanelState, status: "waiting" };
    case "local_followup_started":
      // Keep the current drawing and its source on screen until the answer replaces them.
      return {
        ...state,
        status: "waiting",
        question: action.question,
        partialSpec: null,
        narration: [],
        script: [],
        lesson: null,
        hook: null,
        trace: [],
        totalMs: null,
        totalCostCny: null,
        error: null,
      };
    case "local_failed":
      return { ...state, status: "error", error: { code: "local", message: action.message, fallback: null } };
    case "routed":
      return {
        ...state,
        status: "routed",
        requestId: action.request_id,
        visualType: action.visual_type,
        language: action.language,
      };
    case "spec_partial":
      return { ...state, status: "drawing", partialSpec: action.spec as Partial<Spec> };
    case "spec_final":
      return {
        ...state,
        status: "drawing",
        spec: action.spec,
        language: action.spec.language,
        visualType: action.spec.type,
        partialSpec: null,
        grounding: action.grounding ?? [],
        source: action.source ?? state.source,
      };
    case "script":
      return { ...state, script: action.segments, lesson: action.lesson?.hook?.trim() ? action.lesson : null };
    case "hook": {
      const text = action.text.trim();
      if (!text) return state;
      // Its voice opens the narration; one that comes after the first clip is only shown.
      const spoken = typeof action.url === "string" && action.url !== "" && state.narration.length === 0;
      return {
        ...state,
        hook: text,
        narration: spoken
          ? [{ elementId: HOOK_CLIP, url: action.url!, durationMs: action.duration_ms ?? 0, part: null, marks: action.marks ?? [], text }]
          : state.narration,
      };
    }
    case "audio":
      return {
        ...state,
        narration: [
          ...state.narration,
          {
            elementId: action.element_id,
            url: action.url,
            durationMs: action.duration_ms,
            part: action.part ?? null,
            marks: action.marks ?? [],
            text: action.text ?? "",
          },
        ],
      };
    case "trace":
      return { ...state, trace: [...state.trace, action] };
    case "done":
      return { ...state, status: "done", totalMs: action.total_ms, totalCostCny: action.total_cost_cny };
    case "error":
      return {
        ...state,
        status: "error",
        error: { code: action.code, message: action.message, fallback: action.fallback ?? null },
      };
    default: {
      const unhandled: never = action;
      return unhandled;
    }
  }
}

/** Grounding for one element, if the agent found it in the source. */
export function groundingFor(state: PanelState, elementId: string): GroundingResult | undefined {
  return state.grounding.find((g) => g.element_id === elementId && g.ok);
}
