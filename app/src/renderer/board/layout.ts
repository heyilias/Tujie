// Where the title, the drawing and the note sit on the board. Usually the whole pane; but when
// the board grew past a short selection (a line or two of a paper), the selection is a band at
// its top or bottom: the drawing then takes the free part, so the source words glowing through
// the glass stay readable, the way a teacher writes under the line they are explaining.
// Pure (tests/boardLayout.test.ts).
import type { Rect } from "@shared/geometry";

export interface BoardLayout {
  /** Top of the title strip. */
  headTop: number;
  /** The drawing's area: distance from the top and from the bottom of the pane. */
  stageTop: number;
  stageBottom: number;
  /** Distance of the note line from the bottom. */
  noteBottom: number;
}

const HEAD = 14;
const STAGE_TOP = 52;
const STAGE_BOTTOM = 46;
const NOTE = 12;
/** The drawing needs at least this much height to move off the selection. */
const MIN_FREE = 200;
const EDGE = 60;

/** The drawing's side margins (its top and bottom come from boardLayout). */
export const STAGE_SIDE = 16;
/** A drawing is not blown up past this to fill a board that grew for it. */
export const FIT_SCALE = 1.25;
/** Content is never fitted below this height; nor below the selection plus this margin. */
const FIT_MIN = 320;
const COVER = 14;

/**
 * The board height its drawing needs (CSS px = DIP), or null to leave the board as it is.
 * The drawing is fitted to the stage's width (up to FIT_SCALE); the board then takes the height
 * that shows it, so there is no empty band under a short diagram, and a tall one gets room. It
 * still covers the selection, and keeps room under a source band so the drawing stays off it.
 */
export function fitHeight(
  size: { width: number; height: number },
  selection: Rect | null,
  drawing: { width: number; height: number },
): number | null {
  if (drawing.width <= 0 || drawing.height <= 0) return null;
  const tall = boardLayout({ width: size.width, height: 100000 }, selection);
  const below = tall.stageTop !== STAGE_TOP;
  // A band at the bottom (a board pushed up by the screen edge): its top cannot move, keep it.
  if (!below && boardLayout(size, selection).stageBottom !== STAGE_BOTTOM) return null;
  const scale = Math.min(FIT_SCALE, (size.width - STAGE_SIDE * 2) / drawing.width);
  let height = tall.stageTop + drawing.height * scale + tall.stageBottom;
  if (selection) {
    const bottom = selection.y + selection.height;
    height = Math.max(height, bottom + COVER, below ? bottom + MIN_FREE : 0);
  }
  return Math.round(Math.max(FIT_MIN, height));
}

export function boardLayout(size: { width: number; height: number }, selection: Rect | null): BoardLayout {
  const base: BoardLayout = { headTop: HEAD, stageTop: STAGE_TOP, stageBottom: STAGE_BOTTOM, noteBottom: NOTE };
  if (!selection || selection.width < size.width * 0.5) return base;
  const top = Math.max(0, selection.y);
  const bottom = Math.min(size.height, selection.y + selection.height);
  if (bottom <= top) return base;
  if (top < EDGE && size.height - bottom >= MIN_FREE) {
    const at = Math.round(bottom);
    return { ...base, headTop: at + 8, stageTop: at + STAGE_TOP - 6 };
  }
  if (bottom > size.height - EDGE && top >= MIN_FREE) {
    const from = Math.round(size.height - top);
    return { ...base, noteBottom: from + 8, stageBottom: from + STAGE_BOTTOM - 4 };
  }
  return base;
}
