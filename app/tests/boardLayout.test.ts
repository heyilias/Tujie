// Where the drawing goes on the board when the source band sits at its top or bottom.
import { describe, expect, it } from "vitest";
import { boardLayout } from "@renderer/board/layout";

const size = { width: 900, height: 340 };
const base = boardLayout(size, null);

describe("boardLayout", () => {
  it("uses the whole pane without a selection or for a narrow one", () => {
    expect(base).toEqual({ headTop: 14, stageTop: 52, stageBottom: 46, noteBottom: 12 });
    expect(boardLayout(size, { x: 10, y: 0, width: 200, height: 40 })).toEqual(base);
  });

  it("draws below a band of text at the top", () => {
    const layout = boardLayout(size, { x: 0, y: 0, width: 900, height: 40 });
    expect(layout.headTop).toBeGreaterThanOrEqual(40);
    expect(layout.stageTop).toBeGreaterThan(layout.headTop);
    expect(layout.stageBottom).toBe(base.stageBottom);
  });

  it("draws above a band of text at the bottom", () => {
    const layout = boardLayout(size, { x: 0, y: 300, width: 900, height: 40 });
    expect(layout.headTop).toBe(base.headTop);
    expect(layout.stageBottom).toBeGreaterThanOrEqual(40);
    expect(layout.noteBottom).toBeGreaterThanOrEqual(40);
  });

  it("keeps the whole pane when the selection fills it (no room to move)", () => {
    expect(boardLayout(size, { x: 0, y: 0, width: 900, height: 340 })).toEqual(base);
  });
});
