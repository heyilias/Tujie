/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * Two items compared along a few dimensions.
 */
export interface ComparisonBody {
  /**
   * @minItems 2
   * @maxItems 2
   */
  items: [string, string];
  /**
   * @minItems 1
   * @maxItems 6
   */
  dimensions:
    | [ComparisonDimension]
    | [ComparisonDimension, ComparisonDimension]
    | [ComparisonDimension, ComparisonDimension, ComparisonDimension]
    | [ComparisonDimension, ComparisonDimension, ComparisonDimension, ComparisonDimension]
    | [ComparisonDimension, ComparisonDimension, ComparisonDimension, ComparisonDimension, ComparisonDimension]
    | [
        ComparisonDimension,
        ComparisonDimension,
        ComparisonDimension,
        ComparisonDimension,
        ComparisonDimension,
        ComparisonDimension
      ];
}
/**
 * This interface was referenced by `ComparisonBody`'s JSON-Schema
 * via the `definition` "ComparisonDimension".
 */
export interface ComparisonDimension {
  /**
   * element id
   */
  name_id: string;
  /**
   * @minItems 2
   * @maxItems 2
   */
  values: [string, string];
}
