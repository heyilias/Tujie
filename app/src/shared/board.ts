// The glass board: a pane of frosted glass laid over the user's selection, on which the
// explanation draws itself. This module is the board's contract between main and renderers
// (what main sends to open it, what the panel streams to it, what the board asks for) plus the
// pure geometry: where the board goes, and where a physical screen box lands on it.
// Pure: no Electron or DOM, so placement and mapping are unit-tested.
import type { GroundingResult, Lesson, ScriptSegment, Source, Spec, WordMark } from "./contracts";
import type { Rect } from "./geometry";
import type { Box, UiLanguage } from "./ipc/channels";

/** Smallest useful board (CSS px): room for a title, a drawing and the toolbar. */
export const BOARD_MIN = { width: 480, height: 320 } as const;

/** A fixture demo has no selection: the board opens at this size in the middle of the screen. */
export const BOARD_DEMO_SIZE = { width: 760, height: 480 } as const;

/**
 * How one display's physical pixels (what the agent's boxes use) map to DIP (what windows use).
 * Within one display the map is linear, even with per-monitor DPI on Windows: `dip` and
 * `physical` are the same point (the display's top-left corner) in both spaces.
 */
export interface DisplayMap {
  dip: { x: number; y: number };
  physical: { x: number; y: number };
  scale: number;
}

/** An image that covers a known physical rectangle of the screen. */
export interface BoardImage {
  /** A data: or blob: URL. */
  url: string;
  box: Box;
}

/**
 * What is under the glass. Real backdrop blur of other apps is not available to a transparent
 * window, so the board is given the frozen screenshot and blurs it itself.
 */
export interface BoardBackdrop {
  /** Blurred and tinted: the frosted glass. Usually the whole display. */
  blur: BoardImage | null;
  /** Sharp: source words glow through the glass from here. Usually the selection's crop. */
  sharp: BoardImage | null;
  /** Fills what no image covers (a demo page's white margin). */
  paper: string;
  /** No picture at all (a fixture demo): this text is set as a faux page behind the glass. */
  pageText?: string | null;
}

/**
 * main → board, once per explanation: where the board is and what is under it. The board is a
 * click-through layer over the whole display: the highlight on the selection, the explanation
 * card docked beside it, and the command pill at the bottom all live in it.
 */
export interface BoardInit {
  /** The pane, in DIP (screen coordinates of Electron windows): the whole display. */
  bounds: Rect;
  /** The display's work area (DIP): the card and the pill stay inside it. Defaults to `bounds`. */
  workArea?: Rect;
  /** The explain hotkey, as the pill shows it ("Ctrl+Shift+E"). */
  hotkey?: string;
  display: DisplayMap;
  backdrop: BoardBackdrop;
  /** The user's selection, physical px (null for a fixture demo). */
  selection: Box | null;
  demo: boolean;
}

/** One narration clip, as far as the board needs it (no URL: the panel plays the voice). */
export interface BoardClip {
  elementId: string;
  durationMs: number;
  part: "read" | "say" | null;
  marks: WordMark[];
  /** The words spoken, for the captions ("" or absent when unknown). */
  text?: string;
}

export type BoardStatus = "idle" | "waiting" | "routed" | "drawing" | "done" | "error";

/** panel → board, whenever the answer changes: everything the board draws. */
export interface BoardContent {
  requestId: string | null;
  status: BoardStatus;
  uiLanguage: UiLanguage;
  spec: Spec | null;
  /** The title and element labels streamed so far, before the spec is final: written on at once. */
  partialTitle: string | null;
  /** The bar's language choice: Auto, or 中 / EN, which new selections then use too. */
  languageChoice?: "auto" | "zh" | "en";
  partialLabels: string[];
  source: Source | null;
  grounding: GroundingResult[];
  script: ScriptSegment[];
  /** The hook and analogy written before the first beat (absent: no intro). */
  lesson?: Lesson | null;
  /** The first sentence, shown and said while the drawing is built (absent: none yet). */
  hook?: string | null;
  narration: BoardClip[];
  /** True when the voice conducts the drawing; false: the board draws at a steady pace. */
  voiced: boolean;
  /** The element hovered in the panel, shown on the board too. */
  hoveredId: string | null;
  question: string | null;
  error: string | null;
  /** What to tell the user when it failed: a message key (renderer i18n) and whether Retry can help. */
  failure: { message: string; retry: boolean } | null;
  /** The answer is the agent's fallback card (the model was slow or down): offer a Retry for the drawing. */
  fallback: boolean;
  demo: boolean;
  /** Follow-ups need the agent (recorded demos cannot answer). */
  canFollowUp: boolean;
  /** Asking by voice: listening or reading the question, and the last question heard (it goes
   *  into the ask box, unsent, each time its id changes). */
  voice?: { status: "idle" | "listening" | "transcribing"; draft: { id: number; text: string } | null };
}

/**
 * panel → board, ~20 times a second: the clock, true at wall time `at` (Date.now()). `ms` is the
 * steady pen's time, running from the moment the drawing arrives (it never waits for audio);
 * `voice` is the narration's playhead across all clips once audio plays, else null. The board
 * draws each element as far as the faster of the two says, and highlights what the voice is on.
 */
export interface BoardClock {
  ms: number;
  playing: boolean;
  at: number;
  voice: { ms: number; playing: boolean } | null;
  /** While the microphone records a question: the voice's level per waveform bar (0..1). */
  mic?: number[] | null;
}

/** board → main (and on to the panel): what the user asked for. */
export type BoardIntent =
  | { kind: "toggle-pause" }
  | { kind: "replay" }
  /** Ask again for the request that failed (same selection, or the same follow-up). */
  | { kind: "retry" }
  /** Draw the same selection again, skipping and replacing the cached drawing. */
  | { kind: "redraw" }
  | { kind: "example" }
  | { kind: "ask"; question: string }
  | { kind: "hover"; elementId: string | null }
  | { kind: "panel" }
  /** The pill's gear: opens the Settings window (main). */
  | { kind: "settings" }
  /** The pill's mic: ask out loud (recorded in the panel). Held: "start" on press, "stop" on
   *  release, and the question is written in the ask box; no action: start or stop (a toggle). */
  | { kind: "mic"; action?: "start" | "stop" }
  /** The pill's language: "auto" follows the question; zh/en re-explain in that language. */
  | { kind: "language"; language: "auto" | "zh" | "en" }
  /** The size its drawing needs (DIP; main keeps it on screen). */
  | { kind: "fit"; bounds: Rect }
  | { kind: "close" };

/** main → panel: whether the board is showing the answer (else the old glass may). */
export interface BoardState {
  open: boolean;
}

// ---- placement --------------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}

/** A selection shorter than this is a band of text: the board grows below it to draw. */
export const BOARD_BAND_HEIGHT = 200;
/** How much room the board leaves for the drawing under such a band. */
export const BOARD_FREE_HEIGHT = 300;

/** The glass reaches this far past the selection (DIP), so its edge lines never touch the rim. */
export const BOARD_MARGIN = 14;

/**
 * Where the board goes: over the selection with a small margin, grown to at least `min` (but
 * never larger than the work area), anchored at the selection's top-left corner and pushed back
 * inside the work area if growing it ran off an edge. Under a short band of text (a line or two
 * of a paper) it leaves room to draw, so the source lines stay readable. All in DIP.
 */
export function placeBoard(selection: Rect, workArea: Rect, min: { width: number; height: number } = BOARD_MIN): Rect {
  const m = BOARD_MARGIN;
  const band = selection.height < BOARD_BAND_HEIGHT ? selection.height + BOARD_FREE_HEIGHT : 0;
  return fitInside(
    {
      x: selection.x - m,
      y: selection.y - m,
      width: selection.width + m * 2,
      height: Math.max(selection.height + m * 2, band),
    },
    workArea,
    min,
  );
}

/**
 * A board of about `want` (DIP), kept on screen: grown to at least `min`, no larger than the
 * work area, and moved back inside it rather than cut. Placing it, and fitting it to what it
 * draws, both end here.
 */
export function fitInside(want: Rect, workArea: Rect, min: { width: number; height: number } = BOARD_MIN): Rect {
  const width = Math.round(Math.min(Math.max(want.width, min.width), workArea.width));
  const height = Math.round(Math.min(Math.max(want.height, min.height), workArea.height));
  return {
    x: Math.round(clamp(want.x, workArea.x, workArea.x + workArea.width - width)),
    y: Math.round(clamp(want.y, workArea.y, workArea.y + workArea.height - height)),
    width,
    height,
  };
}

/** A board of `size` in the middle of the work area (fixture demos have no selection). */
export function centreBoard(workArea: Rect, size: { width: number; height: number } = BOARD_DEMO_SIZE): Rect {
  const width = Math.min(size.width, workArea.width);
  const height = Math.min(size.height, workArea.height);
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
  };
}

// ---- coordinates ------------------------------------------------------------------------------

/** A physical screen box → DIP, on the display `map` describes. */
export function physicalToDip(box: Box, map: DisplayMap): Rect {
  const [x1, y1, x2, y2] = box;
  return {
    x: map.dip.x + (x1 - map.physical.x) / map.scale,
    y: map.dip.y + (y1 - map.physical.y) / map.scale,
    width: (x2 - x1) / map.scale,
    height: (y2 - y1) / map.scale,
  };
}

/** A DIP rectangle → physical screen box (the inverse of physicalToDip). */
export function dipToPhysical(rect: Rect, map: DisplayMap): Box {
  const x1 = Math.round(map.physical.x + (rect.x - map.dip.x) * map.scale);
  const y1 = Math.round(map.physical.y + (rect.y - map.dip.y) * map.scale);
  return [x1, y1, x1 + Math.round(rect.width * map.scale), y1 + Math.round(rect.height * map.scale)];
}

/** A physical screen box → CSS px inside the board's pane (whose DIP bounds are `pane`). */
export function physicalToPane(box: Box, map: DisplayMap, pane: Rect): Rect {
  const dip = physicalToDip(box, map);
  return { x: dip.x - pane.x, y: dip.y - pane.y, width: dip.width, height: dip.height };
}

/**
 * The part of `rect` inside a pane of `size`, `inset` px in from its edges (a source line that
 * runs past the board is cut at the glass, not under the rim). Null if less than `keep` of it
 * would be left.
 */
export function clipToPane(rect: Rect, size: { width: number; height: number }, inset = 6, keep = 0.25): Rect | null {
  const x1 = Math.max(rect.x, inset);
  const y1 = Math.max(rect.y, inset);
  const x2 = Math.min(rect.x + rect.width, size.width - inset);
  const y2 = Math.min(rect.y + rect.height, size.height - inset);
  if (x2 <= x1 || y2 <= y1) return null;
  const left = ((x2 - x1) * (y2 - y1)) / Math.max(1, rect.width * rect.height);
  return left >= keep ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null;
}

/** True if the rectangle shows at least partly inside a pane of this size. */
export function visibleIn(rect: Rect, size: { width: number; height: number }): boolean {
  return rect.width > 0 && rect.height > 0 && rect.x < size.width && rect.y < size.height && rect.x + rect.width > 0 && rect.y + rect.height > 0;
}

const isBox = (value: unknown): value is Box =>
  Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === "number" && Number.isFinite(n));

/**
 * A figure's `BoxAnchor` (`{ box: [x1, y1, x2, y2] }`, pixels in the selection's crop) → physical
 * screen box. The crop is the selection at physical resolution, so crop pixels are screen pixels
 * offset by the selection's corner; `cropScale` (screen px per crop px) covers a resized crop.
 * Returns null for any other anchor, so callers can pass every anchor through.
 */
export function boxAnchorToPhysical(anchor: unknown, selection: Box, cropScale = 1): Box | null {
  if (anchor === null || typeof anchor !== "object") return null;
  const box = (anchor as { box?: unknown }).box;
  if (!isBox(box)) return null;
  const [x1, y1, x2, y2] = box;
  if (x2 <= x1 || y2 <= y1) return null;
  const k = cropScale > 0 ? cropScale : 1;
  return [
    Math.round(selection[0] + x1 * k),
    Math.round(selection[1] + y1 * k),
    Math.round(selection[0] + x2 * k),
    Math.round(selection[1] + y2 * k),
  ];
}

/**
 * The source boxes (physical px) of one element: its grounding's line boxes, else its figure
 * box anchor. Empty when the element has nothing on screen (copied text, added elements).
 */
export function sourceBoxesFor(
  elementId: string,
  spec: Pick<Spec, "elements"> | null,
  grounding: GroundingResult[],
  selection: Box | null,
  cropScale = 1,
): Box[] {
  const found = grounding.find((g) => g.element_id === elementId && g.ok);
  const boxes = (found?.boxes ?? []).filter(isBox) as Box[];
  if (boxes.length > 0) return boxes;
  if (!selection) return [];
  const element = spec?.elements.find((e) => e.id === elementId);
  const fromAnchor = boxAnchorToPhysical(element?.anchor, selection, cropScale);
  return fromAnchor ? [fromAnchor] : [];
}

// ---- the card beside the selection, and the pill ----------------------------------------------

/** The explanation card's size: fitted to its drawing, within these (DIP). The height is never
 * more than the screen has beside the selection (the dock clamps it): a tall flow or concept map
 * beside a centred PDF page is narrow, and 600 made it scroll where the screen had room. */
export const CARD_MAX = { width: 640, height: 820 } as const;
export const CARD_MIN = { width: 300, height: 170 } as const;
/** Between the selection and the card. */
export const CARD_GAP = 22;
/** The card keeps this far from the work area's edges. */
export const CARD_EDGE = 12;
/** The command pill, at the bottom centre of the work area. */
export const PILL_SIZE = { width: 640, height: 50 } as const;
export const PILL_BOTTOM = 18;

export type DockSide = "right" | "left" | "below" | "above" | "inside";

export interface Dock {
  rect: Rect;
  side: DockSide;
}

const SIDES: Exclude<DockSide, "inside">[] = ["right", "left", "below", "above"];

/**
 * Where the card goes: beside the selection, inside `area`. The first side (right, left, below,
 * above) where the whole card fits wins; else the side that shows the most of it. A wide
 * selection (a paragraph across the page) leaves only short strips above and below it: there the
 * card, when `overlap` is on, keeps its height and slides up over the selection's lower lines
 * (or down over its upper ones) only as far as it needs, since a short card would scroll; the
 * words stay on the page underneath. Without `overlap` it shrinks to the strip. Only a selection
 * that leaves no room on any side gets the card inside it, at its bottom right.
 */
export function dockCard(
  selection: Rect,
  want: { width: number; height: number },
  area: Rect,
  gap: number = CARD_GAP,
  edge: number = CARD_EDGE,
  min: { width: number; height: number } = CARD_MIN,
  overlap = true,
): Dock {
  const a = { x: area.x + edge, y: area.y + edge, r: area.x + area.width - edge, b: area.y + area.height - edge };
  const s = { x: selection.x, y: selection.y, r: selection.x + selection.width, b: selection.y + selection.height };
  const rooms: Record<(typeof SIDES)[number], Rect> = {
    right: { x: s.r + gap, y: a.y, width: a.r - (s.r + gap), height: a.b - a.y },
    left: { x: a.x, y: a.y, width: s.x - gap - a.x, height: a.b - a.y },
    below: { x: a.x, y: s.b + gap, width: a.r - a.x, height: a.b - (s.b + gap) },
    above: { x: a.x, y: a.y, width: a.r - a.x, height: s.y - gap - a.y },
  };
  const w = Math.min(want.width, a.r - a.x);
  const h = Math.min(want.height, a.b - a.y);
  let side: (typeof SIDES)[number] | undefined = SIDES.find((k) => rooms[k].width >= w && rooms[k].height >= h);
  if (!side) {
    let best = 0;
    for (const k of SIDES) {
      const room = rooms[k];
      if (room.width < min.width || room.height < min.height) continue;
      const shown = Math.min(w, room.width) * Math.min(h, room.height);
      if (shown > best) {
        best = shown;
        side = k;
      }
    }
  }
  if (!side) {
    const width = Math.max(1, Math.min(w, s.r - s.x - edge * 2, a.r - a.x));
    const height = Math.max(1, Math.min(h, s.b - s.y - edge * 2, a.b - a.y));
    const x = clamp(s.r - edge - width, a.x, a.r - width);
    const y = clamp(s.b - edge - height, a.y, a.b - height);
    return { side: "inside", rect: { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) } };
  }
  let room = rooms[side];
  if (overlap && (side === "below" || side === "above") && room.height < h) {
    // The strip is too short for the whole card: grow it into the selection, toward the far edge.
    room = side === "below" ? { ...room, y: a.b - h, height: h } : { ...room, height: h };
  }
  const width = Math.min(w, room.width);
  const height = Math.min(h, room.height);
  let x: number;
  let y: number;
  if (side === "right" || side === "left") {
    x = side === "right" ? room.x : room.x + room.width - width;
    y = clamp(s.y, room.y, room.y + room.height - height);
  } else {
    y = side === "below" ? room.y : room.y + room.height - height;
    x = clamp(s.x, room.x, room.x + room.width - width);
  }
  return { side, rect: { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) } };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The thin connector from the selection's edge to the card's (an SVG path), for a dock. */
export function connectorPath(selection: Rect, dock: Dock): { d: string; from: [number, number]; to: [number, number] } | null {
  const s = selection;
  const c = dock.rect;
  const mid = (lo: number, hi: number, at: number, pad: number) => clamp(at, lo + pad, hi - pad);
  if (dock.side === "right" || dock.side === "left") {
    const y1 = mid(s.y, s.y + s.height, c.y + Math.min(c.height / 2, 40), Math.min(10, s.height / 2));
    const x1 = dock.side === "right" ? s.x + s.width : s.x;
    const x2 = dock.side === "right" ? c.x : c.x + c.width;
    const from: [number, number] = [x1, y1];
    const to: [number, number] = [x2, mid(c.y, c.y + c.height, y1, Math.min(22, c.height / 2))];
    const dx = (to[0] - from[0]) / 2;
    return { from, to, d: `M${r1(from[0])} ${r1(from[1])} C${r1(from[0] + dx)} ${r1(from[1])} ${r1(to[0] - dx)} ${r1(to[1])} ${r1(to[0])} ${r1(to[1])}` };
  }
  if (dock.side === "below" || dock.side === "above") {
    // A card slid over the selection (a wide one, see dockCard) touches it already: no line.
    if (dock.side === "below" ? c.y < s.y + s.height : c.y + c.height > s.y) return null;
    const x1 = mid(s.x, s.x + s.width, c.x + Math.min(c.width / 2, 60), Math.min(12, s.width / 2));
    const y1 = dock.side === "below" ? s.y + s.height : s.y;
    const y2 = dock.side === "below" ? c.y : c.y + c.height;
    const from: [number, number] = [x1, y1];
    const to: [number, number] = [mid(c.x, c.x + c.width, x1, Math.min(24, c.width / 2)), y2];
    const dy = (to[1] - from[1]) / 2;
    return { from, to, d: `M${r1(from[0])} ${r1(from[1])} C${r1(from[0])} ${r1(from[1] + dy)} ${r1(to[0])} ${r1(to[1] - dy)} ${r1(to[0])} ${r1(to[1])}` };
  }
  return null;
}

/** The pill's place: bottom centre of the work area. */
export function pillRect(workArea: Rect, size: { width: number; height: number } = PILL_SIZE, bottom: number = PILL_BOTTOM): Rect {
  const width = Math.min(size.width, workArea.width - 24);
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + workArea.height - bottom - size.height),
    width,
    height: size.height,
  };
}

/** The work area the card may use: the pill's band at the bottom is kept free. */
export function cardArea(workArea: Rect, pill: Rect | null): Rect {
  if (!pill) return workArea;
  return { ...workArea, height: Math.max(0, pill.y - 10 - workArea.y) };
}
