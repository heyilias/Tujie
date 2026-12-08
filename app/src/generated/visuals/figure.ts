/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * A guided tour of a figure, chart or diagram in the selection, drawn over the figure itself: each callout points at one part of it (a box anchor, or a quote of one of its labels), in the order a lecturer walks through it, then the takeaway.
 */
export interface FigureBody {
  /**
   * id of the figure region
   */
  region: string;
  figure_kind?: "line_chart" | "bar_chart" | "scatter" | "heatmap" | "diagram" | "image" | "other";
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
}
