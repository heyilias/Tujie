// A recorded live run (contracts/fixtures/recordings): its events are replayed as they came,
// with the page shown where the run's screen boxes say. The recording's boxes are relative to
// its page image; `shiftRun` moves them to where the page window really is on screen.
import type { StreamEvent } from "./contracts";

type Box = [number, number, number, number];

const isBox = (value: unknown): value is Box =>
  Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === "number");

const move = (box: Box, dx: number, dy: number): Box => [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy];

/** A copy of `value` with every screen box (`screen_rect`, `box`, `boxes`) moved by (dx, dy). */
export function shiftRun<T>(value: T, dx: number, dy: number): T {
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node === null || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(node)) {
      if ((key === "screen_rect" || key === "box") && isBox(child)) out[key] = move(child, dx, dy);
      else if (key === "boxes" && Array.isArray(child)) out[key] = child.map((b) => (isBox(b) ? move(b, dx, dy) : b));
      else out[key] = walk(child);
    }
    return out;
  };
  return walk(value) as T;
}

/** The recorded events a demo replays: traces dropped, all under the demo's request id. */
export function recordedEvents(events: StreamEvent[], requestId: string): StreamEvent[] {
  return events.filter((e) => e.event !== "trace").map((e) => ({ ...e, request_id: requestId }) as StreamEvent);
}

/** Audio events of a recording point at `demo-clip:<n>`, the n-th clip sent along with it. */
export const DEMO_CLIP = "demo-clip:";

/** A recorded clip's type from its first bytes: WAV ("RIFF", Kokoro and Windows voices) or MP3
 * (Edge's voice: an ID3 tag or an MPEG frame sync). */
export function clipType(bytes: Uint8Array): string {
  const head = String.fromCharCode(...bytes.subarray(0, 4));
  if (head === "RIFF") return "audio/wav";
  if (head.startsWith("ID3") || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)) return "audio/mpeg";
  return "audio/wav";
}
