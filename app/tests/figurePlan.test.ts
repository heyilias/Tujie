// A figure tour's layout: notes beside their parts, never on each other, arrows to the parts.
import { describe, expect, it } from "vitest";
import type { Rect } from "@shared/geometry";
import { arrowBetween, planFigure, unionRect } from "@renderer/renderers/figurePlan";
import { fitLabel, textWidth, wrapText } from "@renderer/primitives/textFit";

const frame = { x: 200, y: 60, width: 600, height: 400 };
const bounds = { x: 10, y: 40, width: 980, height: 560 };
const parts = [
  { id: "e1", label: "Two curves: train and validation", box: { x: 210, y: 70, width: 150, height: 24 } },
  { id: "e2", label: "y: loss", box: { x: 205, y: 100, width: 60, height: 300 } },
  { id: "e3", label: "Training loss keeps falling", box: { x: 500, y: 300, width: 280, height: 80 } },
  { id: "e4", label: "Validation turns up after epoch 30", box: { x: 560, y: 180, width: 220, height: 60 } },
];

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const within = (r: Rect, b: Rect) => r.x >= b.x && r.y >= b.y && r.x + r.width <= b.x + b.width && r.y + r.height <= b.y + b.height;

describe("planFigure", () => {
  const plan = planFigure({ frame, bounds, parts, takeaway: { id: "e6", label: "Stop where validation turns" }, fontSize: 16, noteWidth: 180 });

  it("keeps every note inside the bounds, off the others and off its own part", () => {
    expect(plan.callouts.map((c) => c.id)).toEqual(["e1", "e2", "e3", "e4"]);
    const notes = plan.callouts.map((c) => c.note);
    for (const [i, callout] of plan.callouts.entries()) {
      expect(within(callout.note, bounds)).toBe(true);
      expect(overlaps(callout.note, callout.box!)).toBe(false);
      notes.forEach((other, j) => j !== i && expect(overlaps(callout.note, other)).toBe(false));
      expect(overlaps(callout.note, plan.takeaway!)).toBe(false);
    }
  });

  it("routes a left-edge part's note to a margin with an arrow, never onto the plot", () => {
    // The y axis of a chart: a tall part along the figure's left edge.
    const axis = { id: "e2", label: "y: loss (×100)", box: { x: 205, y: 100, width: 50, height: 300 } };
    // Room on the left: the note goes there.
    const roomy = planFigure({ frame, bounds, parts: [axis], takeaway: null, fontSize: 16, noteWidth: 180 }).callouts[0]!;
    expect(roomy.onFigure).toBe(false);
    expect(roomy.note.x + roomy.note.width).toBeLessThanOrEqual(frame.x);
    expect(roomy.arrow).not.toBeNull();
    // A board pushed against the screen's left edge (no room on the left): the right margin.
    const tight = { x: 12, y: 40, width: 980, height: 560 };
    const narrow = { ...frame, x: 110 };
    const plan2 = planFigure({ frame: narrow, bounds: tight, parts: [{ ...axis, box: { ...axis.box, x: 115 } }, ...parts.slice(2)], takeaway: null, fontSize: 16, noteWidth: 190 });
    for (const callout of plan2.callouts) {
      expect(callout.onFigure).toBe(false);
      expect(callout.arrow).not.toBeNull();
    }
    expect(plan2.callouts[0]!.note.x).toBeGreaterThanOrEqual(narrow.x + narrow.width);
  });

  it("points an arrow from each note at its part", () => {
    for (const callout of plan.callouts) expect(callout.arrow?.path).toMatch(/^M[\d.-]+ [\d.-]+ Q/);
  });

  it("writes the takeaway under the figure when there is room", () => {
    expect(plan.takeaway!.y).toBeGreaterThanOrEqual(frame.y + frame.height);
    expect(plan.takeaway!.inside).toBe(false);
  });

  it("treats a 'part' that is the whole figure as no part (no outline, no arrow)", () => {
    const whole = planFigure({ frame, bounds, parts: [{ id: "e1", label: "The figure", box: frame }], takeaway: null, fontSize: 16, noteWidth: 180 });
    expect(whole.callouts[0]!.box).toBeNull();
    expect(whole.callouts[0]!.arrow).toBeNull();
  });

  it("outlines big parts lightly", () => {
    expect(plan.callouts.find((c) => c.id === "e2")!.large).toBe(false);
    const big = planFigure({ frame, bounds, parts: [{ id: "e1", label: "A curve", box: { x: 210, y: 70, width: 400, height: 250 } }], takeaway: null, fontSize: 16, noteWidth: 180 });
    expect(big.callouts[0]!.large).toBe(true);
  });

  it("unions boxes and skips an arrow between touching rectangles", () => {
    expect(unionRect([{ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 5, width: 10, height: 10 }])).toEqual({ x: 0, y: 0, width: 30, height: 15 });
    expect(unionRect([])).toBeNull();
    expect(arrowBetween({ x: 0, y: 0, width: 10, height: 10 }, { x: 12, y: 0, width: 10, height: 10 })).toBeNull();
  });
});

describe("text that must fit", () => {
  it("keeps a short label as it is", () => {
    expect(fitLabel("Energy Production", 11, 148)).toEqual({ lines: ["Energy Production"], fontSize: 11 });
  });

  it("wraps a long label to two lines, then shrinks it, but never drops a letter", () => {
    const text = "Energy production for the next steps of the cycle";
    const fitted = fitLabel(text, 11, 120);
    expect(fitted.lines.length).toBeLessThanOrEqual(2);
    expect(fitted.lines.join(" ")).toBe(text);
    for (const line of fitted.lines) expect(textWidth(line, fitted.fontSize)).toBeLessThanOrEqual(120.5);
  });

  it("wraps CJK by character", () => {
    const lines = wrapText("光反应产生能量供卡尔文循环使用", 14, 70);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("")).toBe("光反应产生能量供卡尔文循环使用");
  });
});
