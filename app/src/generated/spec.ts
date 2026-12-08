/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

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
