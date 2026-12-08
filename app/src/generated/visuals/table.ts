/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * A table region from the Source, redrawn with key cells highlighted. Cell text always comes from the Source.
 */
export interface TableBody {
  region: string;
  header_rows?: number;
  /**
   * @maxItems 8
   */
  focus:
    | []
    | [TableFocus]
    | [TableFocus, TableFocus]
    | [TableFocus, TableFocus, TableFocus]
    | [TableFocus, TableFocus, TableFocus, TableFocus]
    | [TableFocus, TableFocus, TableFocus, TableFocus, TableFocus]
    | [TableFocus, TableFocus, TableFocus, TableFocus, TableFocus, TableFocus]
    | [TableFocus, TableFocus, TableFocus, TableFocus, TableFocus, TableFocus, TableFocus]
    | [TableFocus, TableFocus, TableFocus, TableFocus, TableFocus, TableFocus, TableFocus, TableFocus];
  /**
   * @maxItems 4
   */
  insights?: [] | [string] | [string, string] | [string, string, string] | [string, string, string, string];
}
/**
 * This interface was referenced by `TableBody`'s JSON-Schema
 * via the `definition` "TableFocus".
 */
export interface TableFocus {
  /**
   * element id
   */
  element_id: string;
  /**
   * @minItems 1
   */
  cells: [[number, number], ...[number, number][]];
}
