/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * Events sent from the agent to the app over WS /stream/{request_id}. The `event` field tells them apart.
 */
export type StreamEvent =
  | RoutedEvent
  | SpecPartialEvent
  | SpecFinalEvent
  | HookEvent
  | ScriptEvent
  | AudioEvent
  | TraceEvent
  | DoneEvent
  | ErrorEvent;
export type VisualTypeName =
  | "flow"
  | "formula"
  | "stepper"
  | "concept_map"
  | "timeline"
  | "comparison"
  | "table"
  | "code_trace"
  | "text_card"
  | "figure";
export type Language = "zh" | "en";
export type ElementId = string;
export type RegionKind = "text" | "formula" | "table" | "code" | "figure";
/**
 * Screen rectangle in pixels: [x1, y1, x2, y2].
 *
 * @minItems 4
 * @maxItems 4
 */
export type Box = [number, number, number, number];
/**
 * Language of `read` (the source's), which may differ from the explanation's.
 */
export type Language1 = "zh" | "en";

export interface RoutedEvent {
  event: "routed";
  request_id: string;
  protocol_version: 1;
  visual_type: VisualTypeName;
  language: Language;
}
export interface SpecPartialEvent {
  event: "spec_partial";
  request_id: string;
  /**
   * The spec as parsed so far; may be incomplete.
   */
  spec: {};
}
export interface SpecFinalEvent {
  event: "spec_final";
  request_id: string;
  spec: Spec;
  grounding: GroundingResult[];
  /**
   * The Source, so renderers can draw table cells and code lines and highlight quotes.
   */
  source?: Source | null;
}
/**
 * What a model fills and a renderer draws. `body` is validated separately against contracts/visuals/<type>.json.
 */
export interface Spec {
  version: 1;
  type: VisualTypeName;
  language: Language;
  title: string;
  summary: string;
  /**
   * @minItems 1
   * @maxItems 40
   */
  elements: [Element, ...Element[]];
  glossary?: GlossaryEntry[];
  body: {};
}
/**
 * This interface was referenced by `Spec`'s JSON-Schema
 * via the `definition` "Element".
 */
export interface Element {
  id: ElementId;
  label: string;
  term_en?: string | null;
  kind: "source" | "added";
  /**
   * Required when kind is 'source' (enforced by the checker).
   */
  anchor?: QuoteAnchor | CellAnchor | LinesAnchor | BoxAnchor | null;
}
/**
 * This interface was referenced by `Spec`'s JSON-Schema
 * via the `definition` "QuoteAnchor".
 */
export interface QuoteAnchor {
  quote: string;
}
/**
 * This interface was referenced by `Spec`'s JSON-Schema
 * via the `definition` "CellAnchor".
 */
export interface CellAnchor {
  region: string;
  row: number;
  col: number;
  value: string;
}
/**
 * This interface was referenced by `Spec`'s JSON-Schema
 * via the `definition` "LinesAnchor".
 */
export interface LinesAnchor {
  region: string;
  from_line: number;
  to_line: number;
  quote: string;
}
/**
 * Part of a figure, chart or image in the selection (a curve, a panel, an axis): [x1, y1, x2, y2] in pixels of the selection's crop, origin top left. Only on a figure region; the checker turns it into a screen box in the grounding.
 *
 * This interface was referenced by `Spec`'s JSON-Schema
 * via the `definition` "BoxAnchor".
 */
export interface BoxAnchor {
  /**
   * @minItems 4
   * @maxItems 4
   */
  box: [number, number, number, number];
}
/**
 * This interface was referenced by `Spec`'s JSON-Schema
 * via the `definition` "GlossaryEntry".
 */
export interface GlossaryEntry {
  en: string;
  zh: string;
}
export interface GroundingResult {
  element_id: ElementId;
  ok: boolean;
  /**
   * @minItems 2
   * @maxItems 2
   */
  char_range?: [number, number] | null;
  /**
   * Screen boxes of the anchored text, one per line it spans (pixels of the screen it was captured on).
   */
  boxes?: [number, number, number, number][];
  /**
   * The source words the anchor covers, each with its screen box, in reading order. Filled for OCR'd selections whose OCR gives word boxes; narration lights them up one by one.
   */
  words?: GroundedWord[];
  reason?: string | null;
}
export interface GroundedWord {
  text: string;
  /**
   * @minItems 4
   * @maxItems 4
   */
  box: [number, number, number, number];
}
/**
 * What the user selected, after ingest. Built by the agent, never by a model.
 */
export interface Source {
  /**
   * sha256 of the normalised text.
   */
  source_id: string;
  origin: "clipboard" | "ocr";
  text: string;
  regions: Region[];
  screen_rect: Box;
  document_id: string;
  question?: string | null;
}
/**
 * This interface was referenced by `Source`'s JSON-Schema
 * via the `definition` "Region".
 */
export interface Region {
  id: string;
  kind: RegionKind;
  box: Box;
  supported?: boolean;
  /**
   * The region's words. For a figure: the labels OCR found in it (axes, legend, caption), if any.
   */
  text?: string | null;
  latex?: string | null;
  cells?: Cell[][] | null;
  /**
   * Code lines, 1-based when referenced by an anchor.
   */
  lines?: string[] | null;
  /**
   * Programming language of a code region.
   */
  language?: string | null;
}
/**
 * This interface was referenced by `Source`'s JSON-Schema
 * via the `definition` "Cell".
 */
export interface Cell {
  text: string;
  /**
   * @minItems 4
   * @maxItems 4
   */
  box?: [number, number, number, number] | null;
}
/**
 * The explanation's first sentence, written by a small fast call as soon as the selection is read, long before the drawing: shown at once in the card, then spoken. Sent once with its text, then again with its audio (url, duration and word marks) when it is spoken. The narrator's lesson keeps this hook.
 */
export interface HookEvent {
  event: "hook";
  request_id: string;
  language: Language;
  /**
   * One plain sentence (at most about 16 words, or 30 Chinese characters).
   */
  text: string;
  /**
   * The spoken hook's audio; null until it is spoken.
   */
  url?: string | null;
  duration_ms?: number;
  /**
   * Word start times in the spoken hook (positions in `text`).
   */
  marks?: WordMark[];
}
/**
 * When one spoken word starts in an audio clip, and where it is in the clip's text.
 */
export interface WordMark {
  /**
   * Start of the word in the clip, in milliseconds.
   */
  ms: number;
  /**
   * First character of the word in the spoken text (the segment's read or say).
   */
  start: number;
  /**
   * One past its last character.
   */
  end: number;
  /**
   * For a read clip: the indexes of the segment's on-screen words this spoken word covers.
   */
  words?: number[];
}
/**
 * The narration script, in drawing order. Sent right after spec_final with each element's source words to read (say and note still empty), then again, whole, each time the narrator finishes an element: each script event replaces the previous one. Audio for it follows in `audio` events, in playing order; an element's say clip always comes after a script event in which its say is written.
 */
export interface ScriptEvent {
  event: "script";
  request_id: string;
  language: Language;
  segments: ScriptSegment[];
  lesson?: Lesson;
}
/**
 * What TuJie says and writes for one element: it reads the element's source words aloud (lighting them up on screen), explains them, and writes a short note on the glass beside them.
 */
export interface ScriptSegment {
  element_id: ElementId;
  /**
   * The element's source text, read aloud first: its anchor's words as they are on screen. Empty for an added element.
   */
  read: string;
  read_language?: Language1;
  /**
   * The spoken explanation that follows, in the spec's language: one or two short sentences.
   */
  say: string;
  /**
   * The short note written on the glass beside the words (at most about 10 words, or 16 Chinese characters).
   */
  note: string;
  /**
   * The screen words of `read`, in reading order, when the selection was OCR'd.
   */
  words?: GroundedWord[];
  motion?: Motion;
}
/**
 * The visual action played while `say` is spoken. Absent: the element is simply drawn in (show).
 */
export interface Motion {
  /**
   * show: draw the targets in. focus: dim the rest, glow the targets. flow: a pulse travels from targets[0] to targets[1] along their edge. callout: a label slides out from targets[0]. transform: targets[0] morphs into targets[1]. compare: the targets slide side by side, `label` names the difference. count: targets[0]'s number counts up. trace: a chart line or figure part draws itself and its key point pulses.
   */
  action: "show" | "focus" | "flow" | "callout" | "transform" | "compare" | "count" | "trace";
  /**
   * @minItems 1
   * @maxItems 3
   */
  targets: [ElementId] | [ElementId, ElementId] | [ElementId, ElementId, ElementId];
  /**
   * Short text the action shows (a callout's words, a compare's difference): at most about 6 words, or 12 Chinese characters.
   */
  label?: string;
}
/**
 * The intuition the whole explanation builds toward: shown and said before the first beat. Absent until the narrator has written it.
 */
export interface Lesson {
  /**
   * The core idea in one plain sentence (at most about 16 words, or 30 Chinese characters).
   */
  hook: string;
  /**
   * One everyday comparison that makes the idea click (at most about 20 words). Empty when no honest analogy fits.
   */
  analogy?: string;
}
export interface AudioEvent {
  event: "audio";
  request_id: string;
  element_id: ElementId;
  url: string;
  duration_ms: number;
  /**
   * With a script: whether this clip reads the source words aloud or explains them.
   */
  part?: "read" | "say";
  /**
   * Word start times, when the voice reports them (Windows voices do).
   */
  marks?: WordMark[];
  /**
   * The words spoken in this clip (the segment's read or say), for the captions; word marks point into it.
   */
  text?: string;
}
export interface TraceEvent {
  event: "trace";
  request_id: string;
  step: string;
  model?: string | null;
  ms: number;
  tokens_in?: number;
  tokens_out?: number;
  cost_cny?: number;
  note?: string | null;
}
export interface DoneEvent {
  event: "done";
  request_id: string;
  total_ms: number;
  total_cost_cny: number;
  /**
   * When the request's milestones were reached. Optional, for the trace panel and benchmarks: never needed to show the answer.
   */
  timings?: Timings | null;
}
/**
 * Milliseconds from the start of the request to each milestone; null when it was not reached (a cache hit sends no spec_partial, a silent run no audio).
 */
export interface Timings {
  /**
   * The routed event.
   */
  routed_ms?: number | null;
  /**
   * The first hook event (its text).
   */
  hook_ms?: number | null;
  /**
   * The first spec_partial event.
   */
  first_partial_ms?: number | null;
  /**
   * The spec_final event.
   */
  spec_final_ms?: number | null;
  /**
   * The first script event in which an element's explanation (say) is written.
   */
  first_script_ms?: number | null;
  /**
   * The first audio event.
   */
  first_audio_ms?: number | null;
  /**
   * The done event.
   */
  done_ms?: number | null;
}
export interface ErrorEvent {
  event: "error";
  request_id: string;
  code: string;
  message: string;
  fallback?: string | null;
}
