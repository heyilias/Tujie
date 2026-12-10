/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * A guided tour of a figure, chart or diagram in the selection, drawn over the figure itself: each callout points at one part of it (a box anchor, or a quote of one of its labels), in the order a lecturer walks through it, then the takeaway.
 */
export interface FigureBody {
  /**
   * id of the figure region
   */
  region: string;
  figure_kind?: "line_chart" | "bar_chart" | "scatter" | "heatmap" | "diagram" | "image" | "table" | "other";
  /**
   * @minItems 1
   * @maxItems 7
   */
  callouts:
    | [FigureCallout]
    | [FigureCallout, FigureCallout]
    | [FigureCallout, FigureCallout, FigureCallout]
    | [FigureCallout, FigureCallout, FigureCallout, FigureCallout]
    | [FigureCallout, FigureCallout, FigureCallout, FigureCallout, FigureCallout]
    | [FigureCallout, FigureCallout, FigureCallout, FigureCallout, FigureCallout, FigureCallout]
    | [FigureCallout, FigureCallout, FigureCallout, FigureCallout, FigureCallout, FigureCallout, FigureCallout];
  /**
   * element id of what the figure shows, in one line
   */
  takeaway?: string | null;
}
/**
 * This interface was referenced by `FigureBody`'s JSON-Schema
 * via the `definition` "FigureCallout".
 */
export interface FigureCallout {
  /**
   * element id
   */
  element_id: string;
  /**
   * what part of the figure this callout is
   */
  role?: "axis" | "legend" | "series" | "panel" | "region" | "label" | "trend" | "other";
  /**
   * A table's column (or row) graded cell by cell, shown with this callout: each cell's box and how it does on what the column measures.
   *
   * @maxItems 8
   */
  marks?:
    | []
    | [CellMark]
    | [CellMark, CellMark]
    | [CellMark, CellMark, CellMark]
    | [CellMark, CellMark, CellMark, CellMark]
    | [CellMark, CellMark, CellMark, CellMark, CellMark]
    | [CellMark, CellMark, CellMark, CellMark, CellMark, CellMark]
    | [CellMark, CellMark, CellMark, CellMark, CellMark, CellMark, CellMark]
    | [CellMark, CellMark, CellMark, CellMark, CellMark, CellMark, CellMark, CellMark];
}
/**
 * This interface was referenced by `FigureBody`'s JSON-Schema
 * via the `definition` "CellMark".
 */
export interface CellMark {
  /**
   * [x1, y1, x2, y2] in pixels of the selection's crop, like a box anchor
   *
   * @minItems 4
   * @maxItems 4
   */
  box: [number, number, number, number];
  /**
   * good: the best on this column's measure; bad: the worst
   */
  grade: "good" | "mid" | "bad";
}
