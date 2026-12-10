// A table toured on the page: each column's cells graded (green / amber / red), the notes in a
// band below the table, the takeaway drawn once.
import { describe, expect, it } from "vitest";
import type { Spec } from "@shared/contracts";
import type { Box } from "@shared/ipc/channels";
import { cellMarks, figureParts, planFigure } from "@renderer/renderers/figurePlan";

const selection: Box = [100, 50, 780, 180]; // a wide, short table on screen
const toDrawing = ([x1, y1, x2, y2]: Box) => ({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 });

describe("cellMarks", () => {
  it("puts each graded cell on screen and drops boxes it cannot draw", () => {
    const marks = cellMarks(
      [
        { box: [410, 48, 455, 64], grade: "good" },
        { box: [410, 48, 411, 64], grade: "bad" }, // a line, not a cell
        { box: [600, 100, 900, 120], grade: "mid" }, // outside the selection
      ],
      selection,
      toDrawing,
    );
    expect(marks).toEqual([{ box: { x: 510, y: 98, width: 45, height: 16 }, grade: "good" }]);
  });
});

describe("a table's tour", () => {
  const spec = {
    version: 1,
    type: "figure",
    language: "en",
    title: "Attention trades cost for reach",
    summary: "",
    elements: [
      { id: "e1", label: "Sequential operations", kind: "source", anchor: { box: [390, 10, 480, 125] } },
      { id: "e2", label: "Attention: parallel, but n² work", kind: "added" },
    ],
    body: {
      region: "r1",
      figure_kind: "table",
      callouts: [
        { element_id: "e1", marks: [{ box: [410, 48, 455, 64], grade: "good" }, { box: [410, 66, 455, 84], grade: "bad" }] },
        { element_id: "e2" },
      ],
      takeaway: "e2",
    },
  } as unknown as Spec;
  const source = { screen_rect: selection, regions: [{ id: "r1", kind: "figure", box: selection }] } as never;

  it("draws the takeaway once, not also as a callout, and keeps the column's grades", () => {
    const { parts, takeaway } = figureParts(spec, spec.body as never, source, [], toDrawing);
    expect(parts.map((p) => p.id)).toEqual(["e1"]);
    expect(takeaway?.id).toBe("e2");
    expect(parts[0]!.marks!.map((m) => m.grade)).toEqual(["good", "bad"]);
  });

  it("places notes in the band below a table that has no side margins", () => {
    const frame = toDrawing(selection);
    const bounds = { x: frame.x - 8, y: frame.y - 8, width: frame.width + 16, height: frame.height + 268 };
    const parts = ["Layer types", "Work per layer", "Sequential operations", "Maximum path length"].map((label, i) => ({
      id: `e${i + 1}`,
      label,
      box: { x: frame.x + 20 + i * 160, y: frame.y + 10, width: 120, height: frame.height - 20 },
    }));
    const plan = planFigure({ frame, bounds, parts, takeaway: null, fontSize: 16, noteWidth: 190 });
    for (const callout of plan.callouts) {
      expect(callout.onFigure).toBe(false);
      expect(callout.note.y).toBeGreaterThanOrEqual(frame.y + frame.height);
    }
  });
});
