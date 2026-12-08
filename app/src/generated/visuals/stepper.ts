/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * An algorithm shown step by step, with the state after each step.
 */
export interface StepperBody {
  /**
   * Variable name -> value shown at this step.
   */
  initial_state: {
    [k: string]: string | number | boolean;
  };
  /**
   * @minItems 1
   * @maxItems 10
   */
  steps:
    | [StepperStep]
    | [StepperStep, StepperStep]
    | [StepperStep, StepperStep, StepperStep]
    | [StepperStep, StepperStep, StepperStep, StepperStep]
    | [StepperStep, StepperStep, StepperStep, StepperStep, StepperStep]
    | [StepperStep, StepperStep, StepperStep, StepperStep, StepperStep, StepperStep]
    | [StepperStep, StepperStep, StepperStep, StepperStep, StepperStep, StepperStep, StepperStep]
    | [StepperStep, StepperStep, StepperStep, StepperStep, StepperStep, StepperStep, StepperStep, StepperStep]
    | [
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep
      ]
    | [
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep,
        StepperStep
      ];
}
/**
 * This interface was referenced by `StepperBody`'s JSON-Schema
 * via the `definition` "StepperStep".
 */
export interface StepperStep {
  /**
   * element id
   */
  element_id: string;
  /**
   * Variable name -> value shown at this step.
   */
  state: {
    [k: string]: string | number | boolean;
  };
  highlight?: string[];
}
