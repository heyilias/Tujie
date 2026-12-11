// A formula on the card: a long equation shrinks to fit (never wraps, never pushes the card
// wide), and the plot goes under it unless the card has room for both side by side.
import { describe, expect, it } from "vitest";
import { fitScale, MIN_EQUATION_SCALE, plotBeside } from "../src/renderer/renderers/Formula";
import { fitZoom, MIN_FIT_ZOOM, TEXT_SCALE } from "../src/renderer/board/card";

describe("fitScale", () => {
  it("leaves an equation that fits at its size", () => {
    expect(fitScale(500, 420)).toBe(1);
    expect(fitScale(500, 500)).toBe(1);
  });

  it("shrinks a long equation to the width, rounding down so it never overflows", () => {
    const scale = fitScale(490, 621);
    expect(scale).toBeCloseTo(0.78, 2);
    expect(621 * scale).toBeLessThanOrEqual(490);
  });

  it("stops at the smallest readable scale", () => {
    expect(fitScale(100, 1000)).toBe(MIN_EQUATION_SCALE);
  });

  it("does nothing before there is anything to measure", () => {
    expect(fitScale(0, 600)).toBe(1);
    expect(fitScale(500, 0)).toBe(1);
    expect(fitScale(Number.NaN, 600)).toBe(1);
  });
});

describe("plotBeside", () => {
  it("puts the plot under the equation on a normal card", () => {
    expect(plotBeside({ width: 517 })).toBe(false);
  });

  it("puts it beside the equation only when both fit", () => {
    expect(plotBeside({ width: 900 })).toBe(true);
    expect(plotBeside({ width: 863 })).toBe(false);
  });

  it("stacks in the side panel (no room given)", () => {
    expect(plotBeside(null)).toBe(false);
    expect(plotBeside(undefined)).toBe(false);
  });
});

describe("fitZoom (a drawing too tall for the card)", () => {
  it("keeps the usual scale when the drawing fits", () => {
    expect(fitZoom({ width: 400, height: 300 }, 486)).toBe(TEXT_SCALE);
  });

  it("zooms out a little before the card has to scroll", () => {
    const zoom = fitZoom({ width: 400, height: 470 }, 486);
    expect(zoom).toBeLessThan(TEXT_SCALE);
    expect(zoom).toBeGreaterThanOrEqual(MIN_FIT_ZOOM);
    expect(470 * zoom).toBeLessThanOrEqual(486);
  });

  it("never shrinks text below the floor (past it, the card scrolls)", () => {
    expect(fitZoom({ width: 400, height: 2000 }, 486)).toBe(MIN_FIT_ZOOM);
    expect(MIN_FIT_ZOOM * 13).toBeGreaterThanOrEqual(12); // labels stay >= 12 px on screen
  });

  it("does nothing before there is a drawing", () => {
    expect(fitZoom(null, 486)).toBe(TEXT_SCALE);
  });
});
