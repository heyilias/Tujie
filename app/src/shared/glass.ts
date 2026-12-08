// The glass: drawing over the real document (word highlights, underlines, handwritten notes with
// arrows). The panel describes the whole picture as a GlassScene in physical screen pixels; main
// turns it into a GlassSceneDraw in the glass window's CSS pixels; the glass window places the
// notes in free space beside the selection (placeNotes, below) and draws.
// Pure: no Electron or DOM here, so placement is unit-tested.
import type { Box, OverlayRect } from "./ipc/channels";

export interface GlassNote {
  /** Stable id (the element's): a note is written (animated) once, then stays. */
  id: string;
  text: string;
  /** The source words the note explains; its arrow points here. */
  anchor: Box;
  /** False for notes of elements already explained: their arrows fade. */
  active?: boolean;
}

export interface GlassUnderline {
  id: string;
  /** One box per source line; each gets its own pen stroke. */
  boxes: Box[];
}

export interface GlassMark {
  box: Box;
  /** The word being spoken now (stronger), or one already spoken. */
  current: boolean;
}

/** What the glass shows, in physical screen pixels (as the agent sends boxes). */
export interface GlassScene {
  /** The user's selection: notes go in the free space beside it. */
  selection: Box;
  underlines: GlassUnderline[];
  marks: GlassMark[];
  notes: GlassNote[];
}

export interface GlassNoteDraw {
  id: string;
  text: string;
  anchor: OverlayRect;
  active?: boolean;
}

/** The same scene in CSS pixels of the glass window, plus what it must not cover. */
export interface GlassSceneDraw {
  selection: OverlayRect;
  underlines: { id: string; rects: OverlayRect[] }[];
  marks: { rect: OverlayRect; current: boolean }[];
  notes: GlassNoteDraw[];
  /** Areas notes must not cover (the TuJie panel). */
  avoid: OverlayRect[];
  viewport: { width: number; height: number };
}

// ---- note layout ----------------------------------------------------------------------------

export const NOTE_FONT_PX = 22;
export const NOTE_MAX_WIDTH = 280;
const LINE_HEIGHT = 1.35;
const GAP = 28; // between the selection and the notes
const MARGIN = 8; // from the screen edge
const SPACING = 10; // between two notes

const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;

/** Chinese notes are written in a brush-like Kai face, others in a handwriting face. */
export function isCjkNote(text: string): boolean {
  return CJK.test(text);
}

/** Estimated size of a note at NOTE_FONT_PX: Chinese characters ~1 em, others ~0.55 em. */
export function noteSize(text: string): { width: number; height: number } {
  let units = 0;
  for (const char of text) units += CJK.test(char) ? 1 : 0.55;
  const oneLine = units * NOTE_FONT_PX + 8;
  const lines = Math.max(1, Math.ceil(oneLine / NOTE_MAX_WIDTH));
  return {
    width: Math.min(oneLine, NOTE_MAX_WIDTH),
    height: Math.round(lines * NOTE_FONT_PX * LINE_HEIGHT + 6),
  };
}

export type NoteSide = "right" | "left" | "below" | "above";

export interface PlacedNote {
  id: string;
  rect: OverlayRect;
  side: NoteSide;
  /** Arrow from the note's edge to the anchor's nearest edge. */
  arrow: { from: { x: number; y: number }; to: { x: number; y: number } };
}

function overlaps(a: OverlayRect, b: OverlayRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function centreY(rect: OverlayRect): number {
  return rect.y + rect.height / 2;
}

/** The side of the selection with room for the widest note, away from the panel. */
function chooseSide(scene: GlassSceneDraw, width: number, height: number): NoteSide {
  const { selection: sel, viewport, avoid } = scene;
  const column = (x: number): OverlayRect => ({ x, y: sel.y, width, height: Math.max(sel.height, height) });
  const fits = (rect: OverlayRect) =>
    rect.x >= MARGIN && rect.x + rect.width <= viewport.width - MARGIN && !avoid.some((a) => overlaps(a, rect));
  if (fits(column(sel.x + sel.width + GAP))) return "right";
  if (fits(column(sel.x - GAP - width))) return "left";
  const spaceBelow = viewport.height - (sel.y + sel.height) - GAP - MARGIN;
  const spaceAbove = sel.y - GAP - MARGIN;
  // Without a free column, the side with more room wins even if the panel is there.
  if (spaceBelow >= height || spaceBelow >= spaceAbove) {
    const rightRoom = viewport.width - (sel.x + sel.width) - GAP - MARGIN;
    const leftRoom = sel.x - GAP - MARGIN;
    if (Math.max(rightRoom, leftRoom) >= width * 0.8 && spaceBelow < height) return rightRoom >= leftRoom ? "right" : "left";
    return "below";
  }
  return "above";
}

/** Places each note beside the selection, level with its anchor, without overlapping. */
export function placeNotes(scene: GlassSceneDraw): PlacedNote[] {
  const sized = scene.notes.map((note) => ({ note, size: noteSize(note.text) }));
  if (sized.length === 0) return [];
  const widest = Math.max(...sized.map((s) => s.size.width));
  const tallest = Math.max(...sized.map((s) => s.size.height));
  const side = chooseSide(scene, widest, tallest);
  const { selection: sel, viewport } = scene;
  const placed: PlacedNote[] = [];
  // Each arrow lands on the last underlined line of its words, at the selection's edge, so it
  // never crosses the text; the underline (same ink) carries the eye to the words themselves.
  const lastLine = new Map(scene.underlines.map((u) => [u.id, u.rects[u.rects.length - 1]]));
  const target = (note: GlassNoteDraw): OverlayRect => lastLine.get(note.id) ?? note.anchor;

  if (side === "right" || side === "left") {
    // A column; each note level with its anchor, pushed down past the one above it.
    const order = [...sized].sort((a, b) => centreY(target(a.note)) - centreY(target(b.note)));
    let nextTop = MARGIN;
    const rects = order.map(({ note, size }) => {
      const x = side === "right" ? sel.x + sel.width + GAP : sel.x - GAP - size.width;
      const y = Math.max(centreY(target(note)) - size.height / 2, nextTop);
      nextTop = y + size.height + SPACING;
      return { note, rect: { x: Math.max(MARGIN, x), y, width: size.width, height: size.height } };
    });
    // If the column runs off the bottom, slide it all up (never above the screen's top).
    const overflow = nextTop - SPACING - (viewport.height - MARGIN);
    if (overflow > 0) for (const r of rects) r.rect.y = Math.max(MARGIN, r.rect.y - overflow);
    for (const { note, rect } of rects) {
      const fromX = side === "right" ? rect.x - 4 : rect.x + rect.width + 4;
      const toX = side === "right" ? sel.x + sel.width + 2 : sel.x - 2;
      placed.push({
        id: note.id,
        rect,
        side,
        arrow: { from: { x: fromX, y: centreY(rect) }, to: { x: toX, y: centreY(target(note)) } },
      });
    }
  } else {
    // Rows under (or over) the selection: each note as near as it can be to its words' x, left
    // to right, so the arrows run side by side instead of crossing; wrapping as needed.
    const lineOf = (note: GlassNoteDraw) => (side === "below" ? target(note) : note.anchor);
    const midX = (note: GlassNoteDraw) => lineOf(note).x + lineOf(note).width / 2;
    const order = [...sized].sort((a, b) => midX(a.note) - midX(b.note));
    const step = tallest + SPACING;
    // Rows end before the panel if it is beside the rows' band.
    const bandTop = side === "below" ? sel.y + sel.height : 0;
    const bandBottom = side === "below" ? viewport.height : sel.y;
    const rowEnd = Math.min(
      viewport.width - MARGIN,
      ...scene.avoid
        .filter((a) => a.y < bandBottom && a.y + a.height > bandTop && a.x > sel.x + widest)
        .map((a) => a.x - MARGIN),
    );
    let x = MARGIN;
    let row = 0;
    const rects = order.map(({ note, size }) => {
      x = Math.max(x, midX(note) - size.width / 2);
      if (x > MARGIN && x + size.width > rowEnd) {
        // A new row: this note goes under its own words again, as far as the row allows.
        x = Math.max(MARGIN, Math.min(midX(note) - size.width / 2, rowEnd - size.width));
        row += 1;
      }
      const y = side === "below" ? sel.y + sel.height + GAP + row * step : sel.y - GAP - tallest - row * step;
      const rect = { x: Math.min(x, Math.max(MARGIN, rowEnd - size.width)), y, ...size };
      x += size.width + SPACING * 2;
      return { note, rect };
    });
    // Rows that leave the screen slide back as one block (over the selection if they must).
    const bottom = Math.max(...rects.map((r) => r.rect.y + r.rect.height));
    const top = Math.min(...rects.map((r) => r.rect.y));
    const shift =
      bottom > viewport.height - MARGIN ? viewport.height - MARGIN - bottom : top < MARGIN ? MARGIN - top : 0;
    for (const { note, rect } of rects) {
      rect.y += shift;
      // The arrow stops at the selection's edge, under (or over) the middle of the words' line.
      const lineX = midX(note);
      placed.push({
        id: note.id,
        rect,
        side,
        arrow:
          side === "below"
            ? { from: { x: rect.x + rect.width / 2, y: rect.y - 4 }, to: { x: lineX, y: sel.y + sel.height + 2 } }
            : { from: { x: rect.x + rect.width / 2, y: rect.y + rect.height + 4 }, to: { x: lineX, y: sel.y - 2 } },
      });
    }
  }
  return placed;
}

// ---- pen strokes ------------------------------------------------------------------------------

/** A slightly wavy hand-drawn line under a rect (SVG path data); `seed` varies the wobble. */
export function underlinePath(rect: OverlayRect, seed: number): string {
  const y = rect.y + rect.height + 3;
  const x1 = rect.x - 2;
  const x2 = rect.x + rect.width + 2;
  const wobble = (n: number) => Math.sin(seed * 12.9898 + n * 78.233) * 1.6;
  const midA = x1 + (x2 - x1) / 3;
  const midB = x1 + ((x2 - x1) * 2) / 3;
  return `M ${x1.toFixed(1)} ${(y + wobble(1)).toFixed(1)} C ${midA.toFixed(1)} ${(y + wobble(2) + 1.5).toFixed(1)}, ${midB.toFixed(1)} ${(y + wobble(3) - 1.5).toFixed(1)}, ${x2.toFixed(1)} ${(y + wobble(4)).toFixed(1)}`;
}

/** A gently curved arrow shaft (SVG path data) and its head. */
export function arrowPaths(from: { x: number; y: number }, to: { x: number; y: number }): { shaft: string; head: string } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  // Bend sideways by 12% of the length, for a hand-drawn curve.
  const bend = { x: (-dy / length) * length * 0.12, y: (dx / length) * length * 0.12 };
  const control = { x: from.x + dx / 2 + bend.x, y: from.y + dy / 2 + bend.y };
  const shaft = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${control.x.toFixed(1)} ${control.y.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
  // The head follows the curve's direction at its end (from the control point to the tip).
  const ex = to.x - control.x;
  const ey = to.y - control.y;
  const el = Math.hypot(ex, ey) || 1;
  const ux = ex / el;
  const uy = ey / el;
  const size = 10;
  const left = { x: to.x - ux * size - uy * size * 0.55, y: to.y - uy * size + ux * size * 0.55 };
  const right = { x: to.x - ux * size + uy * size * 0.55, y: to.y - uy * size - ux * size * 0.55 };
  const head = `M ${left.x.toFixed(1)} ${left.y.toFixed(1)} L ${to.x.toFixed(1)} ${to.y.toFixed(1)} L ${right.x.toFixed(1)} ${right.y.toFixed(1)}`;
  return { shaft, head };
}

/** The smallest box around several boxes (an element's lines → one anchor). */
export function unionBox(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  return [
    Math.min(...boxes.map((b) => b[0])),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ];
}
