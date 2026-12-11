// The explanation card docks beside the selection, over it only when a wide selection leaves no
// room for the whole card, and stays on the work area.
import { describe, expect, it } from "vitest";
import { CARD_EDGE, CARD_GAP, cardArea, connectorPath, dockCard, pillRect } from "@shared/board";
import type { Rect } from "@shared/geometry";

const work: Rect = { x: 0, y: 0, width: 1536, height: 824 };
const want = { width: 520, height: 360 };
const inside = (r: Rect, a: Rect) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("docking the card", () => {
  it("goes right when there is room, top-aligned with the selection", () => {
    const sel = { x: 100, y: 200, width: 600, height: 300 };
    const dock = dockCard(sel, want, work);
    expect(dock.side).toBe("right");
    expect(dock.rect.x).toBe(sel.x + sel.width + CARD_GAP);
    expect(dock.rect.y).toBe(200);
    expect(dock.rect).toMatchObject(want);
  });

  it("goes left, then below, then above, in that order", () => {
    expect(dockCard({ x: 800, y: 200, width: 600, height: 300 }, want, work).side).toBe("left");
    expect(dockCard({ x: 200, y: 20, width: 1200, height: 300 }, want, work).side).toBe("below");
    expect(dockCard({ x: 200, y: 420, width: 1200, height: 380 }, want, work).side).toBe("above");
  });

  it("shrinks into the side with the most room when the card fits nowhere whole (no overlap)", () => {
    // The user's case: a wide band across a 125% screen (1536 x 864 DIP).
    const sel = { x: 26, y: 298, width: 1230, height: 440 };
    const dock = dockCard(sel, want, work, undefined, undefined, undefined, false);
    expect(["above", "right"]).toContain(dock.side);
    expect(overlaps(dock.rect, sel)).toBe(false);
    expect(inside(dock.rect, work)).toBe(true);
  });

  it("beside a full-width selection, slides over its edge just enough to show the whole card", () => {
    // A paragraph across the page: the strip below is far shorter than the card.
    const area: Rect = { x: 0, y: 0, width: 1240, height: 646 };
    const sel = { x: 110, y: 110, width: 908, height: 269 };
    const tall = { width: 560, height: 440 };
    const dock = dockCard(sel, tall, area);
    expect(dock.side).toBe("below");
    expect(dock.rect).toMatchObject(tall);
    expect(inside(dock.rect, area)).toBe(true);
    // Its bottom sits on the strip's floor, so it covers only as much of the selection as it must.
    expect(dock.rect.y + dock.rect.height).toBe(area.height - CARD_EDGE);
    expect(dock.rect.y).toBeLessThan(sel.y + sel.height);
    expect(dock.rect.y).toBeGreaterThan(sel.y);
    // It no longer needs the connector: it touches the selection.
    expect(connectorPath(sel, dock)).toBeNull();
    // A selection at the bottom of the screen gets the card above, slid down over its top.
    const low = { x: 40, y: 420, width: 1160, height: 200 };
    const up = dockCard(low, tall, area);
    expect(up.side).toBe("above");
    expect(up.rect).toMatchObject(tall);
    expect(up.rect.y).toBe(CARD_EDGE);
    expect(inside(up.rect, area)).toBe(true);
    // Without overlap (the drawing's room), the card is the short strip.
    const strip = dockCard(sel, tall, area, undefined, undefined, undefined, false);
    expect(strip.rect.height).toBe(area.height - CARD_EDGE - (sel.y + sel.height + CARD_GAP));
    expect(overlaps(strip.rect, sel)).toBe(false);
  });

  it("never overlaps a selection that leaves room for the card whole", () => {
    const area: Rect = { x: 0, y: 0, width: 1240, height: 646 };
    const sel = { x: 110, y: 110, width: 908, height: 120 };
    const dock = dockCard(sel, { width: 560, height: 260 }, area);
    expect(dock.side).toBe("below");
    expect(overlaps(dock.rect, sel)).toBe(false);
  });

  it("never covers the selection and stays on the work area", () => {
    for (const sel of [
      { x: 0, y: 0, width: 300, height: 200 },
      { x: 1200, y: 600, width: 300, height: 200 },
      { x: 500, y: 300, width: 400, height: 150 },
      { x: 10, y: 400, width: 700, height: 60 },
    ]) {
      const dock = dockCard(sel, want, work);
      expect(dock.side).not.toBe("inside");
      expect(overlaps(dock.rect, sel)).toBe(false);
      expect(inside(dock.rect, work)).toBe(true);
    }
  });

  it("only a selection that leaves no room takes the card inside it", () => {
    const dock = dockCard({ x: 0, y: 0, width: 1536, height: 824 }, want, work);
    expect(dock.side).toBe("inside");
    expect(inside(dock.rect, work)).toBe(true);
  });
});

describe("the connector and the pill", () => {
  it("runs from the selection's edge to the card's", () => {
    const sel = { x: 100, y: 200, width: 600, height: 300 };
    const dock = dockCard(sel, want, work);
    const line = connectorPath(sel, dock)!;
    expect(line.from[0]).toBe(700);
    expect(line.to[0]).toBe(dock.rect.x);
    expect(line.d.startsWith("M700 ")).toBe(true);
  });

  it("sits at the bottom centre, and keeps the card out of its band", () => {
    const pill = pillRect(work);
    expect(pill.x + pill.width / 2).toBeCloseTo(768, 0);
    expect(pill.y + pill.height).toBeLessThanOrEqual(824);
    const area = cardArea(work, pill);
    expect(area.y + area.height).toBeLessThan(pill.y);
  });
});
