// Where the board goes, and where a physical screen box lands on it (high-DPI, multi-monitor).
import { describe, expect, it } from "vitest";
import {
  BOARD_BAND_HEIGHT,
  BOARD_FREE_HEIGHT,
  BOARD_MARGIN,
  BOARD_MIN,
  boxAnchorToPhysical,
  centreBoard,
  clipToPane,
  fitInside,
  dipToPhysical,
  physicalToDip,
  physicalToPane,
  placeBoard,
  sourceBoxesFor,
  visibleIn,
  type DisplayMap,
} from "@shared/board";
import type { Spec } from "@shared/contracts";

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

const M = BOARD_MARGIN;

describe("placeBoard", () => {
  it("lies over a selection that is big enough, with a small margin", () => {
    const selection = { x: 300, y: 200, width: 700, height: 400 };
    expect(placeBoard(selection, workArea)).toEqual({ x: 300 - M, y: 200 - M, width: 700 + 2 * M, height: 400 + 2 * M });
  });

  it("grows a small selection to the minimum, keeping its top-left corner as the anchor", () => {
    const board = placeBoard({ x: 300, y: 200, width: 120, height: 240 }, workArea);
    expect(board).toEqual({ x: 300 - M, y: 200 - M, width: BOARD_MIN.width, height: BOARD_MIN.height });
  });

  it("leaves room to draw under a short band of text", () => {
    const board = placeBoard({ x: 300, y: 200, width: 900, height: 40 }, workArea);
    expect(board).toEqual({ x: 300 - M, y: 200 - M, width: 900 + 2 * M, height: 40 + BOARD_FREE_HEIGHT });
    // A selection at least a band tall only grows to the minimum.
    expect(placeBoard({ x: 0, y: 0, width: 900, height: BOARD_BAND_HEIGHT }, workArea).height).toBe(BOARD_MIN.height);
  });

  it("stays inside the work area when growing would run off the right or bottom edge", () => {
    const board = placeBoard({ x: 1800, y: 1000, width: 100, height: 30 }, workArea);
    expect(board.x + board.width).toBeLessThanOrEqual(1920);
    expect(board.y + board.height).toBeLessThanOrEqual(1040);
    expect(board.width).toBe(BOARD_MIN.width);
  });

  it("works on a secondary monitor left of and above the primary (negative DIP)", () => {
    const second = { x: -1280, y: -200, width: 1280, height: 984 };
    const board = placeBoard({ x: -1260, y: -180, width: 50, height: 250 }, second);
    expect(board).toEqual({ x: -1260 - M, y: -180 - M, width: 480, height: 320 });
    // At the display's very edge the margin is given up, not the screen.
    expect(placeBoard({ x: -1280, y: -200, width: 600, height: 400 }, second)).toMatchObject({ x: -1280, y: -200 });
  });

  it("is never larger than the work area", () => {
    const board = placeBoard({ x: 0, y: 0, width: 4000, height: 3000 }, workArea);
    expect(board).toEqual(workArea);
  });

  it("centres a demo board", () => {
    expect(centreBoard(workArea, { width: 760, height: 480 })).toEqual({ x: 580, y: 280, width: 760, height: 480 });
  });
});

describe("fitInside (the board resized for its drawing)", () => {
  it("takes the size asked for when it fits", () => {
    expect(fitInside({ x: 100, y: 100, width: 900, height: 500 }, workArea)).toEqual({ x: 100, y: 100, width: 900, height: 500 });
  });

  it("moves back on screen rather than being cut, and keeps the minimum", () => {
    expect(fitInside({ x: -90, y: 900, width: 1040, height: 548 }, workArea)).toEqual({ x: 0, y: 1040 - 548, width: 1040, height: 548 });
    expect(fitInside({ x: 10, y: 10, width: 100, height: 100 }, workArea)).toMatchObject(BOARD_MIN);
  });
});

describe("clipToPane (source glows cut at the glass)", () => {
  const size = { width: 600, height: 400 };
  it("cuts a line that runs past the board's edge", () => {
    expect(clipToPane({ x: -40, y: 20, width: 300, height: 24 }, size)).toEqual({ x: 6, y: 20, width: 254, height: 24 });
  });
  it("drops a line that is mostly outside", () => {
    expect(clipToPane({ x: -280, y: 20, width: 300, height: 24 }, size)).toBeNull();
    expect(clipToPane({ x: 700, y: 20, width: 100, height: 24 }, size)).toBeNull();
  });
  it("leaves a line inside as it is", () => {
    expect(clipToPane({ x: 20, y: 20, width: 100, height: 24 }, size)).toEqual({ x: 20, y: 20, width: 100, height: 24 });
  });
});

describe("board coordinates", () => {
  // A 150 % monitor whose physical origin is not its DIP origin times the scale (Windows).
  const map: DisplayMap = { dip: { x: 1920, y: 0 }, physical: { x: 2880, y: 0 }, scale: 1.5 };

  it("maps physical px to DIP and back", () => {
    const dip = physicalToDip([3030, 300, 3330, 450], map);
    expect(dip).toEqual({ x: 2020, y: 200, width: 200, height: 100 });
    expect(dipToPhysical(dip, map)).toEqual([3030, 300, 3330, 450]);
  });

  it("maps a source line into the pane's CSS px", () => {
    const pane = { x: 2000, y: 180, width: 600, height: 400 };
    expect(physicalToPane([3030, 300, 3330, 450], map, pane)).toEqual({ x: 20, y: 20, width: 200, height: 100 });
  });

  it("knows what shows inside the pane", () => {
    const size = { width: 600, height: 400 };
    expect(visibleIn({ x: 10, y: 10, width: 20, height: 20 }, size)).toBe(true);
    expect(visibleIn({ x: 590, y: 390, width: 20, height: 20 }, size)).toBe(true);
    expect(visibleIn({ x: 600, y: 10, width: 20, height: 20 }, size)).toBe(false);
    expect(visibleIn({ x: -30, y: 10, width: 20, height: 20 }, size)).toBe(false);
  });
});

describe("source boxes, including the figure BoxAnchor", () => {
  const selection: [number, number, number, number] = [1000, 500, 1600, 900];
  const spec = {
    elements: [
      { id: "e1", label: "quoted", kind: "source", anchor: { quote: "words" } },
      { id: "e2", label: "the curve", kind: "source", anchor: { box: [40, 60, 240, 160] } },
      { id: "e3", label: "added", kind: "added", anchor: null },
    ],
  } as unknown as Pick<Spec, "elements">;
  const grounding = [{ element_id: "e1", ok: true, boxes: [[1010, 510, 1200, 530] as [number, number, number, number]] }];

  it("uses the grounding's line boxes", () => {
    expect(sourceBoxesFor("e1", spec, grounding, selection)).toEqual([[1010, 510, 1200, 530]]);
  });

  it("lights every line of a quote from copied text (OCR of the crop gives its lines boxes)", () => {
    const lines: [number, number, number, number][] = [
      [1300, 510, 1590, 530],
      [1010, 540, 1090, 560],
    ];
    const copied = [{ element_id: "e1", ok: true, char_range: [30, 72] as [number, number], boxes: lines }];
    expect(sourceBoxesFor("e1", spec, copied, selection)).toEqual(lines);
    // A quote the OCR could not place (no boxes) has nothing to glow; it is not an error.
    expect(sourceBoxesFor("e1", spec, [{ element_id: "e1", ok: true, boxes: [] }], selection)).toEqual([]);
  });

  it("prefers the checker's screen box for a box anchor over mapping the anchor again", () => {
    const checked = [{ element_id: "e2", ok: true, boxes: [[1040, 560, 1240, 660] as [number, number, number, number]] }];
    expect(sourceBoxesFor("e2", spec, checked, selection)).toEqual([[1040, 560, 1240, 660]]);
  });

  it("maps a box anchor from crop pixels to the screen", () => {
    expect(sourceBoxesFor("e2", spec, grounding, selection)).toEqual([[1040, 560, 1240, 660]]);
    expect(boxAnchorToPhysical({ box: [40, 60, 240, 160] }, selection, 2)).toEqual([1080, 620, 1480, 820]);
  });

  it("ignores anything that is not a well-formed box", () => {
    expect(sourceBoxesFor("e3", spec, grounding, selection)).toEqual([]);
    expect(boxAnchorToPhysical({ box: [10, 10, 5, 20] }, selection)).toBeNull();
    expect(boxAnchorToPhysical({ box: ["a", 1, 2, 3] }, selection)).toBeNull();
    expect(boxAnchorToPhysical({ quote: "x" }, selection)).toBeNull();
    expect(boxAnchorToPhysical(null, selection)).toBeNull();
    expect(sourceBoxesFor("e2", spec, grounding, null)).toEqual([]);
  });
});
