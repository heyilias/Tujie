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
