/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * A formula with a slider per variable and an optional live plot. `expression` uses mathjs syntax (^ for powers, sqrt(), exp(), log()); the agent checks it with sympy after converting ^ to **.
 */
export interface FormulaBody {
  /**
   * For display only.
   */
  latex?: string | null;
  expression: string;
  /**
   * element id
   */
  result_element_id?: string | null;
  /**
   * @minItems 1
   * @maxItems 4
   */
  variables:
    | [FormulaVariable]
    | [FormulaVariable, FormulaVariable]
    | [FormulaVariable, FormulaVariable, FormulaVariable]
    | [FormulaVariable, FormulaVariable, FormulaVariable, FormulaVariable];
  plot?: FormulaPlot | null;
}
/**
 * This interface was referenced by `FormulaBody`'s JSON-Schema
 * via the `definition` "FormulaVariable".
 */
export interface FormulaVariable {
  symbol: string;
  /**
   * element id
   */
  element_id: string;
  min: number;
  max: number;
  default: number;
  step?: number | null;
  unit?: string | null;
}
/**
 * This interface was referenced by `FormulaBody`'s JSON-Schema
 * via the `definition` "FormulaPlot".
 */
export interface FormulaPlot {
  /**
   * symbol on the x axis
   */
  x: string;
  points?: number;
}
