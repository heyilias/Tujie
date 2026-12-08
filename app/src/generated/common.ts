/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * This interface was referenced by `Common`'s JSON-Schema
 * via the `definition` "Language".
 */
export type Language = "zh" | "en";
/**
 * Screen rectangle in pixels: [x1, y1, x2, y2].
 *
 * @minItems 4
 * @maxItems 4
 *
 * This interface was referenced by `Common`'s JSON-Schema
 * via the `definition` "Box".
 */
export type Box = [number, number, number, number];
/**
 * This interface was referenced by `Common`'s JSON-Schema
 * via the `definition` "VisualTypeName".
 */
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
/**
 * This interface was referenced by `Common`'s JSON-Schema
 * via the `definition` "RegionKind".
 */
export type RegionKind = "text" | "formula" | "table" | "code" | "figure";
/**
 * This interface was referenced by `Common`'s JSON-Schema
 * via the `definition` "ElementId".
 */
export type ElementId = string;

/**
 * Small types shared by every other contract.
 */
export interface Common {
  [k: string]: unknown;
}
