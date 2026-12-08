/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * An ordered process. Refers to elements by id only; never carries its own text.
 */
export interface FlowBody {
  /**
   * @minItems 3
   * @maxItems 7
   */
  steps:
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string]
    | [string, string, string, string, string, string]
    | [string, string, string, string, string, string, string];
  edges: FlowEdge[];
  loops?: FlowEdge[];
}
/**
 * This interface was referenced by `FlowBody`'s JSON-Schema
 * via the `definition` "FlowEdge".
 */
export interface FlowEdge {
  source: string;
  target: string;
  label_id?: string | null;
}
