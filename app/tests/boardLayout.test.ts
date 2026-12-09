// Where the drawing goes on the board when the source band sits at its top or bottom.
import { describe, expect, it } from "vitest";
import { boardLayout, fitHeight } from "@renderer/board/layout";
import { writeOnClip } from "@renderer/board/draw";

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

describe("fitHeight (the board sized to its drawing)", () => {
  it("shrinks under a short diagram: no empty band below it", () => {
    // The photosynthesis flow: 628 x 136, under a two-line band at the top of a 680-wide board.
    const height = fitHeight({ width: 680, height: 380 }, { x: 14, y: 14, width: 652, height: 80 }, { width: 628, height: 136 })!;
    expect(height).toBeLessThan(380);
    // ...but keeps the room under the band, so the drawing stays off the source lines.
    expect(height).toBeGreaterThanOrEqual(94 + 200);
  });

  it("grows for a tall drawing, at a readable scale", () => {
    expect(fitHeight({ width: 700, height: 340 }, null, { width: 500, height: 600 })!).toBeGreaterThan(600);
  });

  it("still covers the selection, and is never below the minimum", () => {
    expect(fitHeight({ width: 700, height: 600 }, { x: 14, y: 14, width: 300, height: 520 }, { width: 600, height: 60 })).toBeGreaterThanOrEqual(534);
    expect(fitHeight({ width: 700, height: 600 }, null, { width: 600, height: 20 })).toBe(320);
  });

  it("leaves a board pushed up by the screen edge alone (its band is at the bottom)", () => {
    expect(fitHeight(size, { x: 0, y: 300, width: 900, height: 40 }, { width: 400, height: 100 })).toBeNull();
  });
});

describe("writeOnClip", () => {
  it("hides all at the start and keeps room past the last letter at the end", () => {
    expect(writeOnClip(0)).toBe("inset(-8px calc(100.0% + 0.0px) -8px -32px)");
    expect(writeOnClip(1)).toBe("inset(-8px calc(0.0% + -16.0px) -8px -32px)");
  });
});
