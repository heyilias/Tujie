// Pure geometry helpers shared by main and renderers. No Electron imports, so they are unit-tested.
import type { Box, OverlayRect } from "./ipc/channels";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Turns a drag from (x1, y1) to (x2, y2), in any direction, into a rectangle. */
export function rectFromDrag(x1: number, y1: number, x2: number, y2: number): OverlayRect {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

/** A selection smaller than this (CSS px) is treated as a click and ignored. */
export const MIN_SELECTION = 8;

export function isUsableSelection(rect: OverlayRect): boolean {
  return rect.width >= MIN_SELECTION && rect.height >= MIN_SELECTION;
}

/** CSS px relative to a display → physical screen pixels box. */
export function toPhysicalBox(rect: OverlayRect, display: Rect, scaleFactor: number): Box {
  const x1 = Math.round((display.x + rect.x) * scaleFactor);
  const y1 = Math.round((display.y + rect.y) * scaleFactor);
  return [x1, y1, x1 + Math.round(rect.width * scaleFactor), y1 + Math.round(rect.height * scaleFactor)];
}

/** Physical screen pixels box → CSS px relative to a display. */
export function toDisplayRect(box: Box, display: Rect, scaleFactor: number): OverlayRect {
  const [x1, y1, x2, y2] = box;
  return {
    x: x1 / scaleFactor - display.x,
    y: y1 / scaleFactor - display.y,
    width: (x2 - x1) / scaleFactor,
    height: (y2 - y1) / scaleFactor,
  };
}

/**
 * Where to put the panel: to the right of the selection if it fits, else to the left, else below,
 * else above. If none fits, the candidate that covers the least of the selection once it is
 * pushed inside the work area. Always fully inside the work area.
 */
export function placePanel(selection: Rect, panel: { width: number; height: number }, workArea: Rect, gap = 12): Rect {
  const candidates: { x: number; y: number }[] = [
    { x: selection.x + selection.width + gap, y: selection.y }, // right
    { x: selection.x - gap - panel.width, y: selection.y }, // left
    { x: selection.x, y: selection.y + selection.height + gap }, // below
    { x: selection.x, y: selection.y - gap - panel.height }, // above
  ];
  const fits = (c: { x: number; y: number }) =>
    c.x >= workArea.x &&
    c.y >= workArea.y &&
    c.x + panel.width <= workArea.x + workArea.width &&
    c.y + panel.height <= workArea.y + workArea.height;
  const inside = (c: { x: number; y: number }): Rect => ({
    x: Math.round(clamp(c.x, workArea.x, workArea.x + workArea.width - panel.width)),
    y: Math.round(clamp(c.y, workArea.y, workArea.y + workArea.height - panel.height)),
    width: panel.width,
    height: panel.height,
  });
  // A side that fits horizontally only needs its y pushed inside the work area.
  const sideFits = (c: { x: number; y: number }) => fits({ x: c.x, y: inside(c).y });
  const best =
    candidates.find(fits) ??
    candidates.slice(0, 2).find(sideFits) ??
    candidates.reduce((a, b) => (overlap(inside(b), selection) < overlap(inside(a), selection) ? b : a));
  return inside(best);
}

/** Area shared by two rectangles. */
export function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}
