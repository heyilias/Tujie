/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * The safe fallback: a few key points, no drawing.
 */
export interface TextCardBody {
  /**
   * @minItems 1
   * @maxItems 5
   */
  points:
    | [string]
    | [string, string]
    | [string, string, string]
    | [string, string, string, string]
    | [string, string, string, string, string];
}
