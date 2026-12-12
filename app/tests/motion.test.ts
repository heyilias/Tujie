// The board's motion: easing, when each spoken line's action plays, and what it looks like at
// every moment (pure: the same moment always gives the same frame, so it survives pause,
// replay and scrubbing).
import { describe, expect, it } from "vitest";
import type { ScriptSegment } from "@shared/contracts";
import { planBoard } from "@renderer/board/timeline";
import { INTRO_MS, beatClock, planMotion, segmentRuns, specEdges, steadyEnd, withDefaultMotions, type Beat } from "@renderer/motion/beats";
import { easeInOutCubic, easeOutCubic, spring } from "@renderer/motion/ease";
import { lessonAt, lessonTokens } from "@renderer/motion/lesson";
import { FOCUS_SCALE, MOTION, REST_OPACITY, frameAt, motionAt } from "@renderer/motion/motionAt";
import { kneeOf, pointAlong, trackOf } from "@renderer/motion/geometry";

const beat = (action: Beat["action"], targets: string[], label: string | null = null, start = 1000, end = 4000): Beat => ({
  index: 0,
  action,
  targets,
  label,
  note: "a note",
  start,
  end,
});

const seg = (id: string, motion?: ScriptSegment["motion"]): ScriptSegment => ({ element_id: id, read: "", say: "say", note: `note ${id}`, motion });

describe("easing", () => {
  it("runs 0 → 1 and stays inside it", () => {
    for (const f of [easeOutCubic, easeInOutCubic]) {
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      for (let x = 0; x <= 1; x += 0.05) {
        expect(f(x)).toBeGreaterThanOrEqual(0);
        expect(f(x)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("springs gently: about 1 % past the mark at most, at rest at both ends, never a bounce", () => {
    expect(spring(0)).toBe(0);
    expect(spring(1)).toBe(1);
    const xs = Array.from({ length: 501 }, (_, i) => i / 500);
    const values = xs.map((x) => spring(x));
    const peak = Math.max(...values);
    expect(peak).toBeLessThan(1.02);
    expect(peak).toBeGreaterThan(0.99);
    // After its peak it only settles: no swing back down past the mark worth seeing.
    const after = values.slice(values.indexOf(peak));
    expect(Math.min(...after)).toBeGreaterThan(0.998);
  });
});

describe("beats: when each line's motion plays", () => {
  const narration = [
    { elementId: "lesson", durationMs: 3000, part: "say" as const },
    { elementId: "e1", durationMs: 1200, part: "read" as const },
    { elementId: "e1", durationMs: 2500, part: "say" as const },
    { elementId: "e2", durationMs: 2200, part: "say" as const },
  ];
  const script = [seg("e1", { action: "focus", targets: ["e1"] }), seg("e2", { action: "flow", targets: ["e1", "e2"] })];
  const steady = { items: new Map([["e1", { id: "e1", start: 0, duration: 1000 }], ["e2", { id: "e2", start: 950, duration: 1000 }]]), end: 1950 };

  it("matches the narration's runs to the script in order and skips a lesson clip", () => {
    const runs = segmentRuns(script, narration);
    expect(runs.map((r) => r.segment)).toEqual([0, 1]);
    expect(runs[0]).toMatchObject({ start: 3000, sayStart: 4200, sayEnd: 6700 });
  });

  it("plays each motion from its first read word to the end of its explanation; the lesson is shown on the steady clock", () => {
    const plan = planMotion({ script, narration, steady, voiced: true, lesson: { hook: "Errors flow backwards", analogy: "Like a relay" } });
    expect(plan.voice!.map((b) => [b.action, b.start, b.end])).toEqual([
      ["focus", 3000, 6700],
      ["flow", 6700, 8900],
    ]);
    expect(plan.intro).toMatchObject({ hook: "Errors flow backwards", analogy: "Like a relay", end: INTRO_MS });
  });

  it("treats a null lesson and a null motion like missing ones", () => {
    const plan = planMotion({ script: [{ ...seg("e1"), motion: null as never }], narration: [{ elementId: "e1", durationMs: 1000, part: "say" }], steady, voiced: true, lesson: null });
    expect(plan.intro).toBeNull();
    expect(plan.voice![0]).toMatchObject({ action: "focus", targets: ["e1"] });
  });

  it("skips a motion that names an element the drawing does not have", () => {
    const bad = seg("e1", { action: "flow", targets: ["e1", "e9"] });
    const plan = planMotion({ script: [bad], narration: [{ elementId: "e1", durationMs: 1000, part: "say" }], steady, voiced: true, known: new Set(["e1", "e2"]) });
    expect(plan.voice![0]).toMatchObject({ action: "focus", targets: ["e1"] });
  });

  it("splits two lines about the same element into two beats", () => {
    const two = [seg("e1", { action: "focus", targets: ["e1"] }), seg("e1", { action: "count", targets: ["e1"] })];
    const plan = planMotion({ script: two, narration: [{ elementId: "e1", durationMs: 1000, part: "say" }, { elementId: "e1", durationMs: 1500, part: "say" }], steady, voiced: true });
    expect(plan.voice!.map((b) => [b.action, b.start, b.end])).toEqual([
      ["focus", 0, 1000],
      ["count", 1000, 2500],
    ]);
  });

  it("a missing motion lifts the segment's own element (focus)", () => {
    const plan = planMotion({ script: [seg("e1")], narration: [{ elementId: "e1", durationMs: 1000, part: "say" }], steady, voiced: true });
    expect(plan.voice![0]).toMatchObject({ action: "focus", targets: ["e1"] });
  });

  it("without a voice follows the steady pen, inside its length", () => {
    const plan = planMotion({ script, narration: [], steady, voiced: false, lesson: null });
    expect(plan.steady.map((b) => [b.start, b.end])).toEqual([
      [500, 1450],
      [1450, 2850],
    ]);
    expect(beatClock(plan, { draw: 600, voice: null }, false)!.ms).toBe(600);
  });

  it("without a voice, beats wait for the intro, a beat apart, and the pen runs long enough for them", () => {
    const plan = planMotion({ script, narration: [], steady, voiced: false, lesson: { hook: "Hook" } });
    expect(plan.steady.map((b) => b.start)).toEqual([INTRO_MS, INTRO_MS + 950]);
    const spec = { type: "flow", elements: [{ id: "e1", label: "a", kind: "source" }, { id: "e2", label: "b", kind: "source" }], body: { steps: ["e1", "e2"], edges: [] } } as never;
    expect(steadyEnd(spec, script, { hook: "Hook" })).toBeGreaterThanOrEqual(INTRO_MS + 950 + 1400);
    const plain = [seg("e1"), seg("e2")];
    expect(steadyEnd(spec, plain, null)).toBe(planBoard({ spec, script: plain, narration: [], voiced: false }).steady.end);
  });

  it("plays nothing while a voiced answer waits for its voice", () => {
    const plan = planMotion({ script, narration: [], steady, voiced: true });
    expect(beatClock(plan, { draw: 600, voice: null }, true)).toBeNull();
  });

  it("works from a real plan's steady schedule", () => {
    const spec = { type: "flow", elements: [{ id: "e1", label: "a", kind: "source" }, { id: "e2", label: "b", kind: "source" }], body: { steps: ["e1", "e2"], edges: [{ source: "e1", target: "e2" }] } } as never;
    const board = planBoard({ spec, script, narration: [], voiced: false });
    const plan = planMotion({ script, narration: [], steady: board.steady, voiced: false });
    expect(plan.steady).toHaveLength(2);
  });
});

describe("motionAt: what each action looks like", () => {
  const mid = 1000 + MOTION.lead + 1200;

  it("is at rest outside its window and at its very edges", () => {
    const b = beat("focus", ["e1"]);
    expect(motionAt(b, 999)).toBeNull();
    expect(motionAt(b, 4000)).toBeNull();
    const start = motionAt(b, 1000)!;
    expect(start.rest).toBeCloseTo(1, 5);
    expect(start.targets.get("e1")).toEqual({ scale: 1, glow: 0 });
    const end = motionAt(b, 3999.9)!;
    expect(end.rest).toBeGreaterThan(0.99);
    expect(end.targets.get("e1")!.scale).toBeCloseTo(1, 3);
  });

  it("focus: dims the rest to about 35 %, the target glows (breathing) at 1.04", () => {
    const f = motionAt(beat("focus", ["e1"]), mid)!;
    expect(f.rest).toBeCloseTo(REST_OPACITY.focus, 2);
    expect(f.targets.get("e1")!.scale).toBeCloseTo(FOCUS_SCALE, 3);
    expect(f.targets.get("e1")!.glow).toBeGreaterThan(0.77);
    expect(f.targets.get("e1")!.glow).toBeLessThanOrEqual(1);
    expect(motionAt(beat("focus", ["e1"]), 1000 + MOTION.lead + MOTION.settle)!.targets.get("e1")!.glow).toBeCloseTo(1, 2);
  });

  it("flow: a pulse travels from the first target to the second, which lights up on arrival", () => {
    const b = beat("flow", ["e1", "e2"]);
    const early = motionAt(b, 1000 + MOTION.lead + 100 + MOTION.travel * 0.5)!;
    expect(early.comet!.along).toBeGreaterThan(0.3);
    expect(early.comet!.along).toBeLessThan(0.7);
    expect(early.targets.get("e2")!.glow).toBe(0);
    const late = motionAt(b, mid)!;
    expect(late.comet).toBeNull();
    expect(late.targets.get("e2")!.glow).toBeCloseTo(1, 2);
  });

  it("callout: the label slides out on its leader, the note when there is no label", () => {
    const f = motionAt(beat("callout", ["e1"], "the mass"), mid)!;
    expect(f.callout).toMatchObject({ target: "e1", label: "the mass", leader: 1, slide: 1 });
    expect(motionAt(beat("callout", ["e1"]), mid)!.callout!.label).toBe("a note");
    const sliding = motionAt(beat("callout", ["e1"], "x"), 1000 + MOTION.lead + MOTION.stagger + 120)!;
    expect(sliding.callout!.slide).toBeGreaterThan(0);
    expect(sliding.callout!.slide).toBeLessThan(1);
  });

  it("compare: the two come together with the difference between them, then go back", () => {
    const b = beat("compare", ["a", "b"], "faster");
    expect(motionAt(b, mid)!.compare).toMatchObject({ a: "a", b: "b", label: "faster", together: 1 });
    expect(motionAt(b, 3999)!.compare!.together).toBeLessThan(0.05);
  });

  it("count: the number ticks up and ends on its value", () => {
    const b = beat("count", ["e1"]);
    expect(motionAt(b, 1000 + MOTION.lead + MOTION.count / 2)!.count!.p).toBeGreaterThan(0.5);
    expect(motionAt(b, mid)!.count!.p).toBe(1);
  });

  it("trace: draws the outline, then pulses its key point twice", () => {
    const b = beat("trace", ["e1"]);
    expect(motionAt(b, 1000 + MOTION.lead + MOTION.trace / 2)!.trace!.draw).toBeCloseTo(0.5, 1);
    const pulsing = motionAt(b, 1000 + MOTION.lead + MOTION.trace + 100)!.trace!;
    expect(pulsing.draw).toBe(1);
    expect(pulsing.pulse).not.toBeNull();
    expect(motionAt(b, 1000 + MOTION.lead + MOTION.trace + MOTION.pulse * MOTION.pulses + 10)!.trace!.pulse).toBeNull();
  });

  it("transform: a ghost of A is carried onto B and fades as it lands", () => {
    const b = beat("transform", ["a", "b"]);
    const half = motionAt(b, 1000 + MOTION.lead + MOTION.morph / 2)!;
    expect(half.morph!.p).toBeCloseTo(0.5, 1);
    expect(half.morph!.opacity).toBeGreaterThan(0.5);
    expect(motionAt(b, mid)!.morph).toBeNull();
    expect(motionAt(b, mid)!.targets.get("b")!.glow).toBeCloseTo(1, 2);
  });

  it("keeps every entrance within 250-600 ms and staggers within 60-90 ms", () => {
    for (const ms of [MOTION.dimIn, MOTION.scaleIn, MOTION.glowIn, MOTION.travel, MOTION.slide, MOTION.leader, MOTION.compare, MOTION.count, MOTION.trace, MOTION.morph]) {
      expect(ms).toBeGreaterThanOrEqual(250);
      expect(ms).toBeLessThanOrEqual(600);
    }
    expect(MOTION.stagger).toBeGreaterThanOrEqual(60);
    expect(MOTION.stagger).toBeLessThanOrEqual(90);
  });

  it("never has more than two parts in strong motion", () => {
    for (const action of ["show", "focus", "flow", "callout", "transform", "compare", "count", "trace"] as const) {
      const b = beat(action, ["a", "b", "c"], "label");
      for (let t = 1000; t < 4000; t += 10) expect(motionAt(b, t)!.strong).toBeLessThanOrEqual(2);
    }
  });

  it("reduced motion: fades only (no travel, scale or slide)", () => {
    for (const action of ["show", "focus", "flow", "callout", "transform", "compare", "count", "trace"] as const) {
      const b = beat(action, ["a", "b"], "label");
      for (let t = 1000; t < 4000; t += 25) {
        const f = motionAt(b, t, true)!;
        for (const fx of f.targets.values()) expect(fx.scale).toBe(1);
        expect(f.comet).toBeNull();
        expect(f.morph).toBeNull();
        if (f.callout) expect(f.callout.slide).toBe(1);
        if (f.compare) expect(f.compare.together).toBe(0);
        if (f.count) expect(f.count.p).toBe(1);
        if (f.trace) {
          expect(f.trace.draw).toBe(1);
          expect(f.trace.pulse).toBeNull();
        }
        expect(f.strong).toBe(0);
        expect(f.hold).toBeNull();
      }
    }
  });

  it("keeps the line alive while it is held: a spark circles the halo, a focus breathes", () => {
    const b = beat("focus", ["e1"], null, 1000, 9000);
    const entering = motionAt(b, 1000 + MOTION.lead + 200)!;
    expect(entering.hold).toBeNull();
    const at = (ms: number) => motionAt(b, 1000 + MOTION.lead + MOTION.settle + ms)!;
    expect(at(400).hold!.opacity).toBeGreaterThan(0.9);
    expect(at(400).hold!.phase).not.toBeCloseTo(at(1000).hold!.phase, 2);
    const glows = [0, 500, 1100, 1600].map((ms) => at(ms).targets.get("e1")!.glow);
    expect(Math.max(...glows) - Math.min(...glows)).toBeGreaterThan(0.15);
    expect(Math.min(...glows)).toBeGreaterThan(0.75);
    // It eases out with the line, so the next one starts from a calm drawing.
    expect(motionAt(b, 8999.9)!.hold?.opacity ?? 0).toBeLessThan(0.02);
  });

  it("flow: the comet runs again every couple of seconds while the line is held", () => {
    const b = beat("flow", ["e1", "e2"], null, 1000, 9000);
    const again = 1000 + MOTION.lead + 100 + MOTION.again + MOTION.travel / 2;
    const f = motionAt(b, again)!;
    expect(f.comet).toMatchObject({ from: "e1", to: "e2" });
    expect(f.comet!.along).toBeGreaterThan(0.3);
    expect(f.comet!.along).toBeLessThan(0.7);
    expect(motionAt(b, again, true)!.comet).toBeNull();
  });

  it("trace: after its two pulses, pulses again while the line is held", () => {
    const b = beat("trace", ["e1"], null, 1000, 9000);
    const quiet = 1000 + MOTION.lead + MOTION.trace + MOTION.pulse * MOTION.pulses;
    expect(motionAt(b, quiet + 10)!.trace!.pulse).toBeNull();
    expect(motionAt(b, quiet + MOTION.again - MOTION.pulse / 2)!.trace!.pulse).toBeCloseTo(0.5, 1);
  });

  it("on a figure, runs a comet down the note's arrow while held, and spotlights the part", () => {
    const b = beat("focus", ["e1"], null, 1000, 9000);
    const held = (ms: number) => motionAt(b, 1000 + MOTION.lead + MOTION.settle + ms)!;
    expect(held(MOTION.travel / 2).hold!.arrow).toBeCloseTo(0.5, 1);
    expect(held(MOTION.travel + 100).hold!.arrow).toBeNull();
    expect(held(MOTION.again + MOTION.travel / 2).hold!.arrow).toBeCloseTo(0.5, 1);
    expect(held(0).spot).toBeCloseTo(1, 2);
    expect(motionAt(b, 1000)!.spot).toBeCloseTo(0, 2);
    // Reduced motion still spotlights (a fade), without the spark or the comet.
    expect(motionAt(b, 1000 + MOTION.lead + MOTION.settle, true)!.spot).toBeCloseTo(1, 2);
  });

  it("frameAt picks the beat whose window holds the moment", () => {
    const beats = [beat("focus", ["a"], null, 0, 1000), { ...beat("count", ["b"], null, 1000, 2000), index: 1 }];
    expect(frameAt(beats, 500)!.action).toBe("focus");
    expect(frameAt(beats, 1500)!.beat).toBe(1);
    expect(frameAt(beats, 2500)).toBeNull();
  });
});

describe("the lesson intro", () => {
  it("cuts the hook into words, Chinese into pairs of characters", () => {
    expect(lessonTokens("Errors flow backwards")).toEqual(["Errors ", "flow ", "backwards"]);
    expect(lessonTokens("误差从后往前传，逐层分账")).toEqual(["误差", "从后", "往前", "传，", "逐层", "分账"]);
  });

  it("writes the hook on word by word, big, then settles into the compact line", () => {
    const intro = { hook: "a b c", analogy: "d e", end: 4000 };
    const start = lessonAt(intro, 0, 3, 2);
    expect(start.big).toBe(1);
    expect(start.hook).toEqual([0, 0, 0]);
    const writing = lessonAt(intro, 400, 3, 2);
    expect(writing.hook[0]).toBeGreaterThan(writing.hook[2]!);
    expect(writing.drawing).toBeLessThan(1);
    const settled = lessonAt(intro, 4000, 3, 2);
    expect(settled).toMatchObject({ big: 0, compact: 1, drawing: 1 });
  });

  it("without a voice goes straight to the compact line", () => {
    const f = lessonAt({ hook: "a", analogy: "", end: 0 }, 2000, 1, 0);
    expect(f).toMatchObject({ big: 0, compact: 1, hook: [1] });
  });

  it("shows nothing before its clock starts", () => {
    expect(lessonAt({ hook: "a", analogy: "", end: 3000 }, null, 1, 0).compact).toBe(0);
  });
});

describe("tracks", () => {
  it("finds the point along a polyline, and a curve's knee", () => {
    const track = trackOf([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
    expect(pointAlong(track, 0.75)).toEqual({ x: 10, y: 5 });
    const dip = [0, 1, 2, 3, 4].map((x) => ({ x: x * 20, y: 100 - 40 * Math.sin((x / 4) * Math.PI) }));
    expect(kneeOf(dip)).toEqual(dip[2]);
  });
});

describe("default motions (a line with no cue still moves something)", () => {
  // The narrator sends null for no motion, so the tests do too.
  const seg = (element_id: string, motion: unknown = null, note = "") => ({ element_id, motion: motion as ScriptSegment["motion"], note });
  const known = new Set(["a", "b", "c"]);

  it("finds a body's arrows, nested or not", () => {
    const edges = specEdges({ steps: ["a", "b"], edges: [{ source: "a", target: "b" }], loops: [{ source: "b", target: "a" }] });
    expect([...edges].sort()).toEqual(["a->b", "b->a"]);
    expect(specEdges(undefined).size).toBe(0);
  });

  it("runs a comet along the arrow from the previous line's element, else lifts the element", () => {
    const out = withDefaultMotions([seg("a"), seg("b"), seg("a")], { type: "flow", edges: new Set(["a->b"]), known });
    expect(out.map((s) => s.motion)).toEqual([
      { action: "focus", targets: ["a"] },
      { action: "flow", targets: ["a", "b"] },
      { action: "flow", targets: ["b", "a"] },
    ]);
  });

  it("slides a formula part's note out, and keeps a usable cue as it is", () => {
    const cue = { action: "count" as const, targets: ["b"] as [string] };
    const out = withDefaultMotions([seg("a", null, "squared"), seg("b", cue)], { type: "formula", known });
    expect(out[0]!.motion).toEqual({ action: "callout", targets: ["a"] });
    expect(out[1]!.motion).toBe(cue);
  });

  it("gives a line the narrator only cued as a show a real motion (a show plays nothing)", () => {
    const show = (id: string) => ({ action: "show" as const, targets: [id] as [string], label: null });
    const out = withDefaultMotions([seg("a", show("a")), seg("b", show("b")), seg("c", show("c"))], { type: "flow", edges: new Set(["a->b"]), known });
    expect(out.map((s) => s.motion)).toEqual([
      { action: "focus", targets: ["a"] },
      { action: "flow", targets: ["a", "b"] },
      { action: "focus", targets: ["c"] },
    ]);
  });

  it("replaces a cue naming an unknown element, and leaves an unknown element alone", () => {
    const out = withDefaultMotions([seg("a", { action: "focus", targets: ["zz"] }), seg("zz")], { known });
    expect(out[0]!.motion).toEqual({ action: "focus", targets: ["a"] });
    expect(out[1]!.motion).toBeNull();
  });
});
