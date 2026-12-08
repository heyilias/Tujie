/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * A code region from the Source, walked through step by step. Code lines always come from the Source; states are the model's walkthrough, shown as example values. The code is never run.
 */
export interface CodeTraceBody {
  region: string;
  /**
   * @minItems 1
   * @maxItems 12
   */
  steps:
    | [CodeStep]
    | [CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep, CodeStep]
    | [
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep,
        CodeStep
      ];
}
/**
 * This interface was referenced by `CodeTraceBody`'s JSON-Schema
 * via the `definition` "CodeStep".
 */
export interface CodeStep {
  /**
   * element id
   */
  element_id: string;
  from_line: number;
  to_line: number;
  state?: {
    [k: string]: string | number | boolean;
  } | null;
}
