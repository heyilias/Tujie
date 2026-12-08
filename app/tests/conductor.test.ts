import { describe, expect, it } from "vitest";
import type { Source } from "@shared/contracts";
import { glassSceneAt, marksAt, revealAt, revealKey, sceneKey } from "@renderer/state/conductor";
import { revealCss } from "@renderer/panel/reveal";
import { initialPanelState, type NarrationClip } from "@renderer/state/panelState";

type B = [number, number, number, number];
const source = { screen_rect: [100, 200, 900, 400], origin: "ocr" } as unknown as Source;
const word = (x: number): { text: string; box: B } => ({ text: `w${x}`, box: [x, 210, x + 40, 230] });
const script = [
  { element_id: "e1", read: "w100 w150 w200", say: "First idea.", note: "idea one", words: [word(100), word(150), word(200)] },
  { element_id: "e2", read: "w300", say: "Second idea.", note: "idea two", words: [word(300)] },
];
const grounding = [
  { element_id: "e1", ok: true, boxes: [[100, 210, 240, 230]] as B[] },
  { element_id: "e2", ok: true, boxes: [[300, 210, 340, 230]] as B[] },
];
const clip = (elementId: string, part: "read" | "say", marks: NarrationClip["marks"] = []): NarrationClip => ({
  elementId,
  url: `/${elementId}-${part}`,
  durationMs: 2000,
  part,
  marks,
});
const narration = [
  clip("e1", "read", [
    { ms: 100, start: 0, end: 4, words: [0] },
    { ms: 500, start: 5, end: 9, words: [1] },
    { ms: 900, start: 10, end: 14, words: [2] },
  ]),
  clip("e1", "say"),
  clip("e2", "read", [{ ms: 100, start: 0, end: 4, words: [0] }]),
  clip("e2", "say"),
];
const state = { ...initialPanelState, source, script, grounding, narration };

describe("the conductor", () => {
  it("draws nothing before the voice starts, and everything without a voice", () => {
    const before = glassSceneAt(state, { clip: -1, ms: 0 });
    expect(before?.underlines).toEqual([]);
    expect(before?.notes).toEqual([]);
    const silent = glassSceneAt(state, null);
    expect(silent?.notes.map((n) => n.id)).toEqual(["e1", "e2"]);
  });

  it("lights each word as it is read, the spoken one darker, and underlines the element", () => {
    const early = glassSceneAt(state, { clip: 0, ms: 50 });
    expect(early?.underlines.map((u) => u.id)).toEqual(["e1"]);
    expect(early?.marks).toEqual([]);
    expect(early?.notes).toEqual([]);

    const mid = glassSceneAt(state, { clip: 0, ms: 600 });
    expect(mid?.marks).toEqual([
      { box: [100, 210, 140, 230], current: false },
      { box: [150, 210, 190, 230], current: true },
    ]);
  });

  it("writes the note when the explanation starts, and keeps it for later elements", () => {
    const saying = glassSceneAt(state, { clip: 1, ms: 10 });
    expect(saying?.notes.map((n) => [n.id, n.active])).toEqual([["e1", true]]);
    expect(saying?.marks).toEqual([]); // the read words go dark while it is explained

    const next = glassSceneAt(state, { clip: 2, ms: 150 });
    expect(next?.underlines.map((u) => u.id)).toEqual(["e1", "e2"]);
    expect(next?.notes.map((n) => [n.id, n.active])).toEqual([["e1", false]]);
    expect(next?.marks).toEqual([{ box: [300, 210, 340, 230], current: true }]);
  });

  it("skips word indexes that are not on screen", () => {
    const odd = clip("e2", "read", [{ ms: 0, start: 0, end: 1, words: [0, 7] }]);
    expect(marksAt({ script }, odd, 10)).toEqual([{ box: [300, 210, 340, 230], current: true }]);
  });

  it("changes its key only when the drawing changes", () => {
    const a = sceneKey(glassSceneAt(state, { clip: 0, ms: 520 }));
    const b = sceneKey(glassSceneAt(state, { clip: 0, ms: 880 }));
    const c = sceneKey(glassSceneAt(state, { clip: 0, ms: 920 }));
    expect(a).toBe(b);
    expect(c).not.toBe(b);
    expect(sceneKey(null)).toBe("none");
  });
});

describe("the diagram reveal", () => {
  it("shows the whole diagram without a playhead", () => {
    expect(revealAt(state, null)).toBeNull();
    expect(revealKey(null)).toBe("all");
  });

  it("holds back every narrated element before the voice starts", () => {
    expect(revealAt(state, { clip: -1, ms: 0 })).toEqual({ hidden: ["e1", "e2"], current: null });
  });

  it("reveals each element when the voice reaches it and marks it current", () => {
    expect(revealAt(state, { clip: 0, ms: 10 })).toEqual({ hidden: ["e2"], current: "e1" });
    expect(revealAt(state, { clip: 1, ms: 10 })).toEqual({ hidden: ["e2"], current: "e1" });
    expect(revealAt(state, { clip: 2, ms: 10 })).toEqual({ hidden: [], current: "e2" });
  });

  it("never hides an element the narration does not speak about", () => {
    const partial = { ...state, script: script.slice(0, 1), narration: narration.slice(0, 2) };
    expect(revealAt(partial, { clip: -1, ms: 0 })?.hidden).toEqual(["e1"]);
  });

  it("turns the reveal into scoped rules on the elements' ids", () => {
    const css = revealCss({ hidden: ["e2"], current: "e1" });
    expect(css).toContain('.tj-reveal [data-element-id="e2"]{opacity:0.12');
    expect(css).toContain('.tj-reveal [data-element-id="e1"]{animation:tj-pulse');
    expect(revealCss(null)).not.toContain("opacity:0.12");
  });
});
