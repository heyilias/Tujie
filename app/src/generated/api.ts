/* Generated from contracts/ by scripts/codegen-ts.mjs. Do not edit. */

/**
 * Screen rectangle in pixels: [x1, y1, x2, y2].
 *
 * @minItems 4
 * @maxItems 4
 */
export type Box = [number, number, number, number];
export type Language = "zh" | "en";

/**
 * HTTP request and response bodies of the agent service.
 */
export interface Api {
  [k: string]: unknown;
}
/**
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "ExplainRequest".
 */
export interface ExplainRequest {
  screen_rect: Box;
  crop_png_base64?: string | null;
  clipboard_text?: string | null;
  question?: string | null;
  language_override?: Language | null;
  /**
   * Window title, used to group selections by document.
   */
  document_hint?: string | null;
  /**
   * Draw again instead of reusing a cached drawing; the new one replaces it.
   */
  fresh?: boolean;
}
/**
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "ExplainAccepted".
 */
export interface ExplainAccepted {
  request_id: string;
  /**
   * Path of the WebSocket to read events from.
   */
  stream_path: string;
}
/**
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "HealthResponse".
 */
export interface HealthResponse {
  status: "ok";
  version: string;
  protocol_version: number;
}
/**
 * A follow-up on a finished explanation. Answered like /explain: returns ExplainAccepted.
 *
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "FollowupRequest".
 */
export interface FollowupRequest {
  /**
   * The explanation being followed up.
   */
  request_id: string;
  kind: "example" | "question" | "language";
  question?: string | null;
  language?: Language | null;
}
/**
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "VoiceRequest".
 */
export interface VoiceRequest {
  audio_base64: string;
  mime_type: string;
}
/**
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "VoiceResult".
 */
export interface VoiceResult {
  text: string;
  language: Language;
}
/**
 * This interface was referenced by `Api`'s JSON-Schema
 * via the `definition` "GlossaryResponse".
 */
export interface GlossaryResponse {
  document_id: string;
  entries: GlossaryEntry[];
}
export interface GlossaryEntry {
  en: string;
  zh: string;
}
