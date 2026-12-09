// The glass board: a pane of frosted glass laid over the user's selection, on which the
// explanation draws itself. This module is the board's contract between main and renderers
// (what main sends to open it, what the panel streams to it, what the board asks for) plus the
// pure geometry: where the board goes, and where a physical screen box lands on it.
// Pure: no Electron or DOM, so placement and mapping are unit-tested.
import type { GroundingResult, ScriptSegment, Source, Spec, WordMark } from "./contracts";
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

/** main → board, once per explanation: where the board is and what is under it. */
export interface BoardInit {
  /** The pane, in DIP (screen coordinates of Electron windows). */
  bounds: Rect;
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
  partialLabels: string[];
  source: Source | null;
  grounding: GroundingResult[];
  script: ScriptSegment[];
  narration: BoardClip[];
  /** True when the voice conducts the drawing; false: the board draws at a steady pace. */
  voiced: boolean;
  /** The element hovered in the panel, shown on the board too. */
  hoveredId: string | null;
  question: string | null;
  error: string | null;
  demo: boolean;
  /** Follow-ups need the agent (recorded demos cannot answer). */
  canFollowUp: boolean;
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
}

/** board → main (and on to the panel): what the user asked for. */
export type BoardIntent =
  | { kind: "toggle-pause" }
  | { kind: "replay" }
  | { kind: "example" }
  | { kind: "ask"; question: string }
  | { kind: "hover"; elementId: string | null }
  | { kind: "panel" }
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
