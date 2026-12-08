/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * Events in order. Array order is time order.
 */
export interface TimelineBody {
  /**
   * @minItems 3
   * @maxItems 10
   */
  events:
    | [TimelineEvent, TimelineEvent, TimelineEvent]
    | [TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent]
    | [TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent]
    | [TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent]
    | [TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent, TimelineEvent]
    | [
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent
      ]
    | [
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent
      ]
    | [
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent,
        TimelineEvent
      ];
}
/**
 * This interface was referenced by `TimelineBody`'s JSON-Schema
 * via the `definition` "TimelineEvent".
 */
export interface TimelineEvent {
  /**
   * element id
   */
  element_id: string;
  date_text: string;
}
