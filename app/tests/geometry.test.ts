import { describe, expect, it } from "vitest";
import { isUsableSelection, overlap, placePanel, rectFromDrag, toDisplayRect, toPhysicalBox } from "@shared/geometry";

const display = { x: 1920, y: 0, width: 1280, height: 720 };

describe("geometry", () => {
  it("normalises a drag in any direction", () => {
    expect(rectFromDrag(100, 80, 20, 10)).toEqual({ x: 20, y: 10, width: 80, height: 70 });
  });

  it("ignores clicks", () => {
    expect(isUsableSelection(rectFromDrag(5, 5, 7, 9))).toBe(false);
    expect(isUsableSelection(rectFromDrag(5, 5, 50, 50))).toBe(true);
  });

  it("round-trips CSS px and physical pixels on a scaled second display", () => {
    const rect = { x: 100, y: 50, width: 200, height: 40 };
    const box = toPhysicalBox(rect, display, 1.5);
    expect(box).toEqual([3030, 75, 3330, 135]);
    expect(toDisplayRect(box, display, 1.5)).toEqual(rect);
  });

  it("puts the panel right of the selection, else left, else below, always on screen", () => {
    const panel = { width: 520, height: 640 };
    const work = { x: 0, y: 0, width: 1920, height: 1040 };
    expect(placePanel({ x: 100, y: 100, width: 300, height: 100 }, panel, work).x).toBe(412);
    expect(placePanel({ x: 1500, y: 100, width: 300, height: 100 }, panel, work).x).toBe(968);
    const below = placePanel({ x: 300, y: 100, width: 1400, height: 100 }, panel, work);
    expect(below).toMatchObject({ x: 300, y: 212 });
  });

  it("when nothing fits, covers as little of the selection as possible", () => {
    const panel = { width: 520, height: 640 };
    // Seen in real use on a 1.05-scaled laptop: a wide paragraph in the middle of a short screen.
    const work = { x: 0, y: 0, width: 1529, height: 815 };
    const selection = { x: 451, y: 342, width: 557, height: 34 };
    const placed = placePanel(selection, panel, work);
    expect(overlap(placed, selection)).toBe(0);
    expect(placed.x + placed.width).toBeLessThanOrEqual(1529);
    expect(placed.y + placed.height).toBeLessThanOrEqual(815);

    const wide = { x: 300, y: 600, width: 1400, height: 100 };
    const full = { x: 0, y: 0, width: 1920, height: 1040 };
    const best = placePanel(wide, panel, full);
    for (const other of [{ x: 300, y: 400 }, { x: 1400, y: 400 }]) {
      expect(overlap(best, wide)).toBeLessThanOrEqual(overlap({ ...other, ...panel }, wide));
    }
  });
});
