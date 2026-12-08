import { describe, expect, it } from "vitest";
import {
  arrowPaths,
  isCjkNote,
  noteSize,
  placeNotes,
  underlinePath,
  unionBox,
  type GlassSceneDraw,
} from "@shared/glass";
import type { OverlayRect } from "@shared/ipc/channels";
import { glassSceneFor } from "@renderer/state/glassScene";
import { initialPanelState } from "@renderer/state/panelState";
import type { Source } from "@shared/contracts";

const viewport = { width: 1456, height: 819 };

function scene(selection: OverlayRect, anchors: OverlayRect[], avoid: OverlayRect[] = []): GlassSceneDraw {
  return {
    selection,
    underlines: [],
    marks: [],
    notes: anchors.map((anchor, i) => ({ id: `e${i + 1}`, text: `note number ${i + 1}`, anchor })),
    avoid,
    viewport,
  };
}

function overlap(a: OverlayRect, b: OverlayRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const line = (y: number): OverlayRect => ({ x: 60, y, width: 600, height: 20 });

describe("glass notes", () => {
  it("measures Chinese wider per character and wraps long notes", () => {
    expect(isCjkNote("光反应 → 能量")).toBe(true);
    expect(isCjkNote("q·k scores")).toBe(false);
    expect(noteSize("光反应").width).toBeGreaterThan(noteSize("abc").width);
    const long = noteSize("a note that is far too long to sit on a single line beside the text");
    expect(long.width).toBeLessThanOrEqual(280);
    expect(long.height).toBeGreaterThan(noteSize("short").height);
  });

  it("writes notes in the free column right of the selection, level with their words", () => {
    const placed = placeNotes(scene({ x: 50, y: 200, width: 700, height: 120 }, [line(210), line(260), line(300)]));
    expect(placed.map((p) => p.side)).toEqual(["right", "right", "right"]);
    for (const p of placed) expect(p.rect.x).toBeGreaterThanOrEqual(750);
    expect(Math.abs(placed[0]!.rect.y + placed[0]!.rect.height / 2 - 220)).toBeLessThan(2);
    // No two notes overlap, and each arrow ends at its words' right edge.
    expect(overlap(placed[0]!.rect, placed[1]!.rect)).toBe(false);
    expect(overlap(placed[1]!.rect, placed[2]!.rect)).toBe(false);
    // Arrows stop at the selection's edge, level with their words: they never cross the text.
    expect(placed[0]!.arrow.to).toEqual({ x: 50 + 700 + 2, y: 220 });
  });

  it("goes left when the panel covers the right side", () => {
    const panel = { x: 800, y: 0, width: 656, height: 819 };
    const placed = placeNotes(scene({ x: 400, y: 200, width: 380, height: 100 }, [line(210)], [panel]));
    expect(placed[0]!.side).toBe("left");
    expect(placed[0]!.rect.x + placed[0]!.rect.width).toBeLessThanOrEqual(400);
    expect(overlap(placed[0]!.rect, panel)).toBe(false);
  });

  it("keeps rows below the selection clear of the panel", () => {
    const panel = { x: 900, y: 60, width: 540, height: 700 };
    const anchors = [line(110), line(150), line(190), line(230), line(270)];
    const placed = placeNotes(scene({ x: 50, y: 100, width: 1000, height: 200 }, anchors, [panel]));
    expect(placed.every((p) => p.side === "below")).toBe(true);
    for (const p of placed) {
      expect(overlap(p.rect, panel)).toBe(false);
      expect(p.arrow.to.y).toBe(302);
    }
  });

  it("goes below a selection as wide as the screen, without leaving it", () => {
    const placed = placeNotes(scene({ x: 10, y: 100, width: 1436, height: 200 }, [line(120), line(160)]));
    expect(placed.map((p) => p.side)).toEqual(["below", "below"]);
    for (const p of placed) {
      expect(p.rect.y).toBeGreaterThanOrEqual(300);
      expect(p.rect.x + p.rect.width).toBeLessThanOrEqual(viewport.width);
    }
    expect(overlap(placed[0]!.rect, placed[1]!.rect)).toBe(false);
  });

  it("never stacks wrapped rows on top of each other on a narrow screen", () => {
    const narrow = { ...scene({ x: 20, y: 80, width: 270, height: 400 }, [line(90), line(150), line(200), line(260), line(300)]), viewport: { width: 310, height: 620 } };
    const placed = placeNotes(narrow);
    for (let a = 0; a < placed.length; a++) {
      for (let b = a + 1; b < placed.length; b++) expect(overlap(placed[a]!.rect, placed[b]!.rect)).toBe(false);
      expect(placed[a]!.rect.y + placed[a]!.rect.height).toBeLessThanOrEqual(620);
    }
  });

  it("slides a long column up so it stays on the screen", () => {
    const anchors = Array.from({ length: 8 }, (_, i) => line(700 + i * 10));
    const placed = placeNotes(scene({ x: 50, y: 680, width: 700, height: 120 }, anchors));
    for (const p of placed) expect(p.rect.y + p.rect.height).toBeLessThanOrEqual(viewport.height);
  });

  it("draws pen strokes as SVG paths", () => {
    expect(underlinePath({ x: 10, y: 10, width: 100, height: 20 }, 1)).toMatch(/^M 8\.0 3\d\.\d C /);
    const { shaft, head } = arrowPaths({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(shaft).toMatch(/^M 0\.0 0\.0 Q /);
    expect(head).toContain("L 100.0 0.0");
  });

  it("unions an element's line boxes into one anchor", () => {
    expect(unionBox([[10, 20, 50, 30], [5, 32, 40, 44]])).toEqual([5, 20, 50, 44]);
    expect(unionBox([])).toBeNull();
  });
});

describe("glass scene from the panel state", () => {
  const source = { screen_rect: [100, 200, 900, 400], origin: "ocr" } as unknown as Source;
  const script = [
    { element_id: "e1", read: "light", say: "Light first.", note: "light in", words: [] },
    { element_id: "e2", read: "", say: "Added idea.", note: "", words: [] },
  ];
  const grounding = [
    { element_id: "e1", ok: true, boxes: [[110, 210, 300, 230], [110, 235, 200, 255]] as [number, number, number, number][] },
  ];

  it("underlines grounded elements and anchors each note on its lines", () => {
    const scene = glassSceneFor({ ...initialPanelState, source, script, grounding });
    expect(scene?.selection).toEqual([100, 200, 900, 400]);
    expect(scene?.underlines).toEqual([{ id: "e1", boxes: grounding[0]!.boxes }]);
    expect(scene?.notes).toEqual([{ id: "e1", text: "light in", anchor: [110, 210, 300, 255] }]);
  });

  it("draws nothing before the script arrives", () => {
    expect(glassSceneFor({ ...initialPanelState, source, grounding })).toBeNull();
  });
});
