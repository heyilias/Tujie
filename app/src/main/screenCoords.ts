// DIP (what Electron windows use) ↔ physical screen pixels (what the agent and Windows use).
// On Windows each monitor can have its own scale factor and the DIP origin of a secondary monitor
// is not simply its physical origin divided by its scale, so Electron's own converters are used
// there. Elsewhere the pure helpers in @shared/geometry (multiply by the scale factor) are exact.
import { screen, type Display } from "electron";
import type { DisplayMap } from "@shared/board";
import { toDisplayRect, toPhysicalBox, type Rect } from "@shared/geometry";
import type { Box, OverlayRect } from "@shared/ipc/channels";

const win32 = process.platform === "win32";

/** A rectangle in CSS px relative to `display` → physical screen box. */
export function displayRectToPhysical(rect: OverlayRect, display: Display): Box {
  if (!win32) return toPhysicalBox(rect, display.bounds, display.scaleFactor);
  const dip: Rect = { x: display.bounds.x + rect.x, y: display.bounds.y + rect.y, width: rect.width, height: rect.height };
  const p = screen.dipToScreenRect(null, dip);
  return [p.x, p.y, p.x + p.width, p.y + p.height];
}

/** A physical screen box → the display it is on, and the box in CSS px relative to that display. */
export function physicalToDisplayRect(box: Box): { display: Display; rect: OverlayRect } {
  const [x1, y1, x2, y2] = box;
  if (!win32) {
    const display = screen.getDisplayNearestPoint({ x: x1, y: y1 });
    return { display, rect: toDisplayRect(box, display.bounds, display.scaleFactor) };
  }
  const dip = screen.screenToDipRect(null, { x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
  const display = screen.getDisplayMatching(dip);
  return {
    display,
    rect: { x: dip.x - display.bounds.x, y: dip.y - display.bounds.y, width: dip.width, height: dip.height },
  };
}

/** How `display`'s physical pixels map to DIP (linear within one display). */
export function displayMapOf(display: Display): DisplayMap {
  const dip = { x: display.bounds.x, y: display.bounds.y };
  if (!win32) return { dip, physical: { x: dip.x * display.scaleFactor, y: dip.y * display.scaleFactor }, scale: display.scaleFactor };
  return { dip, physical: screen.dipToScreenPoint(dip), scale: display.scaleFactor };
}
