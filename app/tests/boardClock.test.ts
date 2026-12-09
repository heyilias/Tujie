// The board's clock rule: the pen never waits for the voice, never steps back, and hands the
// highlight to the voice once audio plays.
import { describe, expect, it } from "vitest";
import type { BoardClock } from "@shared/board";
import { BOARD_END_MS, boardClockOf } from "@renderer/state/boardFeed";
import { currentOf, monotonic, planBoard, progressOf, voiceNow, type BoardTimes } from "@renderer/board/timeline";

const spec = {
  type: "flow" as const,
  body: { edges: [{ from: "a", to: "b", label: "e" }] },
  elements: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ],
} as unknown as Parameters<typeof planBoard>[0]["spec"];
const script = [{ element_id: "a" }, { element_id: "b" }, { element_id: "c" }];
const narration = [
  { elementId: "a", durationMs: 4000 },
  { elementId: "b", durationMs: 4000 },
  { elementId: "c", durationMs: 4000 },
];

describe("the clock the panel sends", () => {
  it("draws on the steady pen before any audio, voice on", () => {
    // Live: the drawing has arrived, the voice is 13 s away.
    const clock = boardClockOf({ now: 10, steady: { ms: 2500, end: 4000, paused: false }, voiced: true, voice: null, ended: false });
    expect(clock.ms).toBe(2500);
    expect(clock.playing).toBe(true);
    expect(clock.voice).toBeNull();
  });

  it("carries the voice's playhead once audio plays, beside the pen", () => {
    const clock = boardClockOf({
      now: 10,
      steady: { ms: 9000, end: 4000, paused: false },
      voiced: true,
      voice: { ms: 300, playing: true },
      ended: false,
    });
    expect(clock.ms).toBe(4000); // the pen is done: everything is drawn
    expect(clock.playing).toBe(false);
    expect(clock.voice).toEqual({ ms: 300, playing: true });
  });

  it("ignores the voice when it is off, and ends with everything drawn", () => {
    expect(boardClockOf({ now: 1, steady: { ms: 100, end: 4000, paused: false }, voiced: false, voice: { ms: 9, playing: true }, ended: false }).voice).toBeNull();
    const done = boardClockOf({ now: 1, steady: { ms: 100, end: 4000, paused: false }, voiced: true, voice: null, ended: true });
    expect(done.ms).toBe(4000);
    expect(done.voice?.ms).toBe(BOARD_END_MS);
    expect(done.playing).toBe(false);
  });

  it("has no time before a drawing", () => {
    expect(boardClockOf({ now: 1, steady: null, voiced: true, voice: null, ended: false })).toMatchObject({ ms: 0, playing: false, voice: null });
  });
});

describe("the times the board shows", () => {
  it("never steps back for jitter, but takes a replay", () => {
    expect(monotonic(null, 100)).toBe(100);
    expect(monotonic(1000, 900)).toBe(1000); // a late report after extrapolating ahead
    expect(monotonic(1000, 1200)).toBe(1200);
    expect(monotonic(9000, 0)).toBe(0); // a replay
    expect(monotonic(500, null)).toBeNull();
  });

  it("extrapolates the voice from the report", () => {
    const clock: BoardClock = { ms: 0, playing: false, at: 1000, voice: { ms: 200, playing: true } };
    expect(voiceNow(clock, 1100)).toBe(300);
    expect(voiceNow({ ...clock, voice: null }, 1100)).toBeNull();
  });

  it("never un-draws an element when the voice arrives behind the pen", () => {
    const steadyOnly = planBoard({ spec, script, narration: [], voiced: true });
    const withVoice = planBoard({ spec, script, narration, voiced: true });
    const before: BoardTimes = { draw: 3000, voice: null };
    const drawn = ["a", "b", "c"].map((id) => progressOf(steadyOnly, id, false, before));
    expect(drawn[0]).toBe(1); // drawn before any audio
    expect(drawn.some((p) => p > 0)).toBe(true);
    // The voice starts at 0: elements the pen drew stay drawn.
    const after: BoardTimes = { draw: 3050, voice: 0 };
    ["a", "b", "c"].forEach((id, i) => expect(progressOf(withVoice, id, false, after)).toBeGreaterThanOrEqual(drawn[i]!));
  });

  it("lets the voice draw ahead of the pen, and highlights what the voice is on", () => {
    const plan = planBoard({ spec, script, narration, voiced: true });
    // The pen is paused at the start; the voice is on "c".
    const t: BoardTimes = { draw: 0, voice: 8500 };
    expect(progressOf(plan, "c", false, t)).toBeGreaterThan(0);
    expect(currentOf(plan, narration, t)).toBe("c");
    // Before the voice, the pen's element is the current one.
    expect(currentOf(plan, narration, { draw: 0, voice: null })).toBe("a");
  });
});
