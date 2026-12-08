/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * Related concepts and the relations between them.
 */
export interface ConceptMapBody {
  /**
   * @minItems 4
   * @maxItems 12
   */
  nodes:
    | [string, string, string, string]
    | [string, string, string, string, string]
    | [string, string, string, string, string, string]
    | [string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string, string, string]
    | [string, string, string, string, string, string, string, string, string, string, string, string];
  edges: ConceptEdge[];
  /**
   * element id
   */
  center?: string | null;
}
/**
 * This interface was referenced by `ConceptMapBody`'s JSON-Schema
 * via the `definition` "ConceptEdge".
 */
export interface ConceptEdge {
  /**
   * element id
   */
  source: string;
  /**
   * element id
   */
  target: string;
  /**
   * element id
   */
  relation_id?: string | null;
}
