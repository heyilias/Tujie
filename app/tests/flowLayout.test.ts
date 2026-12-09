import { describe, expect, it } from "vitest";
import { boxFor } from "@renderer/primitives/textFit";
import { flowLayout } from "@renderer/renderers/flowLayout";

const steps = ["a", "b", "c", "d", "e"];
const box = { width: 120, height: 56 };

describe("a flow's layout", () => {
  it("is one row when there is no room limit", () => {
    const layout = flowLayout(steps, box);
    expect(layout.rows).toBe(1);
    expect(new Set([...layout.positions.values()].map((p) => p.y)).size).toBe(1);
  });

  it("wraps into balanced rows, a snake, inside the room (never wider)", () => {
    const layout = flowLayout(steps, box, { width: 517, height: 400 });
    expect(layout.width).toBeLessThanOrEqual(517);
    expect([layout.perRow, layout.rows]).toEqual([3, 2]);
    const p = (id: string) => layout.positions.get(id)!;
    // Row 1 left to right, then down: the 4th step sits right under the 3rd, the 5th to its left.
    expect(p("a").x).toBeLessThan(p("b").x);
    expect(p("d").x).toBe(p("c").x);
    expect(p("d").y).toBeGreaterThan(p("c").y);
    expect(p("e").x).toBeLessThan(p("d").x);
  });

  it("never widens a box past its cap (so three still fit a row)", () => {
    const long = [{ label: "Output gradient becomes weight and input gradients" }];
    expect(boxFor(long, 13, 11, 120, 56, 135).width).toBe(135);
    expect(flowLayout(steps, boxFor(long, 13, 11, 120, 56, 135), { width: 517, height: 400 }).perRow).toBe(3);
  });

  it("goes down a column in a narrow room", () => {
    const layout = flowLayout(steps, box, { width: 200, height: 900 });
    expect([layout.perRow, layout.rows]).toEqual([1, 5]);
    expect(layout.width).toBeLessThanOrEqual(200);
  });
});
