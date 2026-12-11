// Turns a failure (an agent error code, or a local error's message) into what the user is told:
// one plain sentence in their language, and whether trying the same selection again can help.
// Pure, so every case is tested without windows or network.
import type { MessageKey } from "../i18n";

export type FailureKind =
  | "offline" // this computer has no network
  | "starting" // the agent is not answering yet (starting up, or stopped)
  | "slow" // the model took too long
  | "service" // the AI service refused or could not be reached
  | "busy" // too many requests for now
  | "connection" // the stream to the agent dropped part-way
  | "noText" // nothing readable in the selection
  | "noVision" // a picture with no text, and no model that can see images
  | "generic";

export interface Failure {
  kind: FailureKind;
  /** The sentence to show (an i18n key). */
  message: MessageKey;
  /** Asking again with the same selection can help (false: the user should select again). */
  retry: boolean;
}

const MESSAGES: Record<FailureKind, MessageKey> = {
  offline: "failOffline",
  starting: "failStarting",
  slow: "failSlow",
  service: "failService",
  busy: "failBusy",
  connection: "failConnection",
  noText: "failNoText",
  noVision: "failNoVision",
  generic: "failGeneric",
};

const NO_RETRY: ReadonlySet<FailureKind> = new Set(["noText", "noVision"]);

/** The agent's error codes (agent/src/tujie_agent/pipeline/errors.py) and the stream's own. */
const BY_CODE: Record<string, FailureKind> = {
  ocr_empty: "noText",
  unsupported_content: "noVision",
  model_timeout: "slow",
  model_unavailable: "service",
  stream_closed: "connection",
};

/** A local error's message (fetch, WebSocket, the agent's HTTP status) → what went wrong. */
function kindOfLocal(message: string): FailureKind {
  if (/HTTP 429/.test(message)) return "busy";
  if (/HTTP 5\d\d/.test(message)) return "service";
  if (/HTTP 40[13]/.test(message)) return "generic";
  // The agent's port is closed: it is starting, or not running.
  if (/failed to fetch|fetch failed|networkerror|load failed|econnrefused|err_connection_refused/i.test(message)) return "starting";
  if (/timed? ?out|timeout/i.test(message)) return "slow";
  return "generic";
}

export function describeFailure(code: string, message: string, online = true): Failure {
  const kind: FailureKind = !online ? "offline" : (BY_CODE[code] ?? (code === "local" ? kindOfLocal(message) : "generic"));
  return { kind, message: MESSAGES[kind], retry: !NO_RETRY.has(kind) };
}

/**
 * The agent's safe fallback (agent/src/tujie_agent/pipeline/fallback_card.py): a text card of key
 * sentences, sent when the model was slow or down. Its summary is fixed, so it is recognised here
 * and offered a Retry, for the drawing once the model is back.
 */
export const FALLBACK_SUMMARIES = [
  "A drawing could not be made, so here are the key points of the selection.",
  "无法生成图解，这里列出所选内容的要点。",
];

export function isFallbackCard(spec: { type: string; summary: string } | null | undefined): boolean {
  return !!spec && spec.type === "text_card" && FALLBACK_SUMMARIES.includes(spec.summary);
}
