/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

export type RegionKind = "text" | "formula" | "table" | "code" | "figure";
/**
 * Screen rectangle in pixels: [x1, y1, x2, y2].
 *
 * @minItems 4
 * @maxItems 4
 */
export type Box = [number, number, number, number];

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
