// The board's timeline: what is drawn at every moment, with and without a voice.
import { describe, expect, it } from "vitest";
import type { Spec, StreamEvent } from "@shared/contracts";
import {
  PACE,
  clipAt,
  clipStarts,
  clockNow,
  currentAt,
  drawOrder,
  fadeAt,
  playheadMs,
  progressAt,
  scheduleBoard,
  seekSteady,
  specEdges,
  startSteady,
  steadyMs,
  strokeProgress,
  strokeWindows,
  toggleSteady,
} from "@renderer/board/timeline";
import { readJson } from "./helpers";

const flow = readJson<Spec>("fixtures", "specs", "flow_tcp_handshake.json");
const run = readJson<{ events: StreamEvent[] }>("fixtures", "recordings", "photosynthesis_en", "run.json");
const recorded = run.events.find((e) => e.event === "spec_final")!.spec;
const narration = run.events
  .filter((e) => e.event === "audio")
  .map((e) => ({ elementId: e.element_id, durationMs: e.duration_ms, part: e.part ?? null, marks: e.marks ?? [] }));
const script = run.events.find((e) => e.event === "script")!.segments;

describe("the playhead on the board's time line", () => {
  const clips = [{ durationMs: 1000 }, { durationMs: 2000 }, { durationMs: 500 }];

  it("lays clips end to end", () => {
    expect(clipStarts(clips)).toEqual([0, 1000, 3000]);
    expect(playheadMs(clips, { clip: 1, ms: 250 })).toBe(1250);
    expect(playheadMs(clips, { clip: -1, ms: 0 })).toBe(0);
    expect(playheadMs(clips, null)).toBe(0);
  });

  it("goes back from time to clip", () => {
    expect(clipAt(clips, 1250)).toEqual({ clip: 1, ms: 250 });
    expect(clipAt(clips, 0)).toEqual({ clip: 0, ms: 0 });
    expect(clipAt(clips, 3600)).toBeNull();
    expect(clipAt(clips, -5)).toBeNull();
  });
});

describe("the schedule without a voice (steady pace)", () => {
  const schedule = scheduleBoard({ spec: flow, script: [], narration: [], voiced: false });

  it("draws elements one after another in order", () => {
    const starts = drawOrder(flow, []).map((id) => schedule.items.get(id)!.start);
    expect(starts).toEqual(starts.map((_, i) => i * PACE.stepMs));
  });

  it("draws each connector only after both its endpoints", () => {
    for (const edge of schedule.edges) {
      const from = schedule.items.get(edge.from)!;
      const to = schedule.items.get(edge.to)!;
      expect(edge.start).toBeGreaterThanOrEqual(from.start + from.duration);
      expect(edge.start).toBeGreaterThanOrEqual(to.start + to.duration);
    }
    expect(schedule.end).toBe(Math.max(...schedule.edges.map((e) => e.start + e.duration), ...[...schedule.items.values()].map((i) => i.start + i.duration)));
  });

  it("writes an edge label once its connector is half drawn", () => {
    for (const edge of schedule.edges.filter((e) => e.labelId)) {
      expect(schedule.items.get(edge.labelId!)!.start).toBeGreaterThanOrEqual(edge.start + edge.duration / 2);
    }
  });
});

describe("the schedule conducted by the recorded voice", () => {
  const schedule = scheduleBoard({ spec: recorded, script, narration, voiced: true });
  const starts = clipStarts(narration);

  it("starts each element when the voice first reaches it", () => {
    expect(schedule.items.get("e1")!.start).toBe(0);
    expect(schedule.items.get("e2")!.start).toBe(starts[2]);
    expect(schedule.items.get("e4")!.start).toBe(starts[4]);
    // e3 labels the e2 → e4 connector and is narrated last: it is written when the voice gets there.
    expect(schedule.items.get("e3")!.start).toBe(starts[8]);
  });

  it("knows which element the board is about at any moment", () => {
    expect(currentAt(schedule, narration, true, 10)).toBe("e1");
    expect(currentAt(schedule, narration, true, starts[4]! + 5)).toBe("e4");
    expect(currentAt(schedule, narration, true, 1e9)).toBeNull();
  });

  it("draws nothing before the voice starts and everything after it ends", () => {
    const all = [...schedule.items.values()];
    expect(all.filter((item) => progressAt(item, 0) > 0)).toEqual([]);
    expect(all.every((item) => progressAt(item, 1e9) === 1)).toBe(true);
  });
});

describe("drawing one element", () => {
  it("progress and the reduced-motion fade share the same moments", () => {
    const item = { start: 1000, duration: 1000 };
    expect(progressAt(item, 900)).toBe(0);
    expect(progressAt(item, 1500)).toBe(0.5);
    expect(progressAt(item, 2500)).toBe(1);
    expect(fadeAt(item, 900)).toBe(0);
    expect(fadeAt(item, 1000 + PACE.fadeMs)).toBe(1);
    expect(progressAt(undefined, 0)).toBe(1);
  });

  it("splits an element among its strokes, box then label, overlapping a little", () => {
    const windows = strokeWindows([1, 1]);
    expect(windows[0]![0]).toBe(0);
    expect(windows[1]![1]).toBe(1);
    expect(windows[1]![0]).toBeLessThan(windows[0]![1]);
    expect(strokeProgress(0, windows[1]!)).toBe(0);
    expect(strokeProgress(1, windows[1]!)).toBe(1);
    expect(strokeWindows([])).toEqual([]);
  });

  it("finds the connectors of flow and concept-map specs only", () => {
    expect(specEdges(flow).length).toBeGreaterThan(0);
    expect(specEdges({ type: "text_card", body: { points: [] } })).toEqual([]);
  });
});

describe("clocks", () => {
  it("extrapolates a running clock between reports, but not far", () => {
    expect(clockNow({ ms: 1000, playing: true, at: 0 }, 100)).toBe(1100);
    expect(clockNow({ ms: 1000, playing: true, at: 0 }, 5000)).toBe(1400);
    expect(clockNow({ ms: 1000, playing: false, at: 0 }, 5000)).toBe(1000);
  });

  it("the steady clock pauses, resumes and seeks", () => {
    let clock = startSteady(1000);
    expect(steadyMs(clock, 1500)).toBe(500);
    clock = toggleSteady(clock, 1500);
    expect(steadyMs(clock, 9000)).toBe(500);
    clock = toggleSteady(clock, 9000);
    expect(steadyMs(clock, 9100)).toBe(600);
    expect(steadyMs(seekSteady(2500, 0, true), 99999)).toBe(2500);
    expect(steadyMs(seekSteady(2500, 0, false), 100)).toBe(2600);
  });
});
