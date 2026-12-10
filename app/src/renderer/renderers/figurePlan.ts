// A figure's guided tour, laid out: for each callout (in narration order) the part of the figure
// it is about, a short handwritten note beside it, and an arrow from the note to the part; then
// the takeaway. The panel lays it out over a small copy of the figure, the board over the real
// one (the screen boxes of the grounding, mapped into the board), so both use this.
// Pure: no DOM (tests/figurePlan.test.ts).
import { sourceBoxesFor } from "@shared/board";
import type { FigureBody, GroundingResult, Source, Spec } from "@shared/contracts";
import type { Rect } from "@shared/geometry";
import type { Box } from "@shared/ipc/channels";
import { textWidth, wrapText } from "../primitives/textFit";

export type Grade = "good" | "mid" | "bad";

/** A table cell graded on its column's measure, shown with the callout about that column. */
export interface CellMarkRect {
  box: Rect;
  grade: Grade;
}

export interface FigurePart {
  id: string;
  label: string;
  /** The part, in the drawing's coordinates; null when only the whole figure is known. */
  box: Rect | null;
  /** A table column's cells, graded (drawing coordinates). */
  marks?: CellMarkRect[];
}

export interface PlacedText {
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
}

export interface PlacedCallout {
  id: string;
  /** The part outlined on the figure (null: no precise part, the note stands alone). */
  box: Rect | null;
  /** A big part (a whole series, a panel): outlined lightly, so outlines don't crowd the figure. */
  large: boolean;
  note: PlacedText;
  /** The note sits on the figure (not in a margin): it gets a sheet behind it, to read. */
  onFigure: boolean;
  /** From the note to the part: a gentle hand-drawn curve, and its arrowhead. */
  arrow: { path: string; head: string } | null;
  marks: CellMarkRect[];
}

export interface FigurePlan {
  callouts: PlacedCallout[];
  takeaway: (PlacedText & { id: string; inside: boolean }) | null;
}

export interface FigurePlanInput {
  /** The figure, in the drawing's coordinates. */
  frame: Rect;
  /** Where notes may go (the frame and the margins around it). */
  bounds: Rect;
  parts: FigurePart[];
  takeaway: { id: string; label: string } | null;
  fontSize: number;
  /** A note wraps at this width. */
  noteWidth: number;
}

const GAP = 14;
const LINE = 1.25;
/** A "part" this much of the whole figure is the whole figure: no outline, no arrow. */
const WHOLE = 0.6;
/** A part this much of the figure is outlined lightly. */
const LARGE = 0.18;

const area = (r: Rect) => Math.max(0, r.width) * Math.max(0, r.height);
const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const inflate = (r: Rect, d: number): Rect => ({ x: r.x - d, y: r.y - d, width: r.width + d * 2, height: r.height + d * 2 });
const inside = (r: Rect, b: Rect) => r.x >= b.x - 0.5 && r.y >= b.y - 0.5 && right(r) <= right(b) + 0.5 && bottom(r) <= bottom(b) + 0.5;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** The union of boxes (null for none). */
export function unionRect(boxes: Rect[]): Rect | null {
  if (boxes.length === 0) return null;
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map(right));
  const y2 = Math.max(...boxes.map(bottom));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

function measure(label: string, fontSize: number, maxWidth: number): { lines: string[]; width: number; height: number } {
  const lines = wrapText(label, fontSize, maxWidth);
  const width = Math.min(maxWidth, Math.max(...lines.map((l) => textWidth(l, fontSize)))) + 4;
  return { lines, width, height: lines.length * fontSize * LINE + 4 };
}

/** The point of `r` nearest to `p`. */
function nearest(r: Rect, p: { x: number; y: number }) {
  return { x: clamp(p.x, r.x, right(r)), y: clamp(p.y, r.y, bottom(r)) };
}

const centre = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** A hand-drawn arrow from `note` to `box`, or null when they touch. */
export function arrowBetween(note: Rect, box: Rect): { path: string; head: string } | null {
  const from = nearest(note, centre(box));
  const to = nearest(box, centre(note));
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 10) return null;
  const ux = dx / length;
  const uy = dy / length;
  const start = { x: from.x + ux * 4, y: from.y + uy * 4 };
  const end = { x: to.x - ux * 3, y: to.y - uy * 3 };
  // Bowed a little to one side, as a hand draws it.
  const bow = Math.min(28, length * 0.18);
  const control = { x: (start.x + end.x) / 2 - uy * bow, y: (start.y + end.y) / 2 + ux * bow };
  // The head follows the curve's last direction (from the control point).
  const hx = end.x - control.x;
  const hy = end.y - control.y;
  const hl = Math.hypot(hx, hy) || 1;
  const [bx, by] = [hx / hl, hy / hl];
  const size = 8;
  const wing = (sign: number) => ({
    x: end.x - bx * size + -by * size * 0.55 * sign,
    y: end.y - by * size + bx * size * 0.55 * sign,
  });
  const a = wing(1);
  const b = wing(-1);
  const f = (n: number) => n.toFixed(1);
  return {
    path: `M${f(start.x)} ${f(start.y)} Q${f(control.x)} ${f(control.y)} ${f(end.x)} ${f(end.y)}`,
    head: `M${f(a.x)} ${f(a.y)} L${f(end.x)} ${f(end.y)} L${f(b.x)} ${f(b.y)}`,
  };
}

/** Where a note of `size` could go for a part at `box` (null: anywhere in the margins). */
function candidates(frame: Rect, box: Rect | null, size: { width: number; height: number }, bounds: Rect): Rect[] {
  const { width: w, height: h } = size;
  const target = box ?? frame;
  const c = centre(target);
  const ys = (y: number) => clamp(y - h / 2, bounds.y, bottom(bounds) - h);
  const xs = (x: number) => clamp(x - w / 2, bounds.x, right(bounds) - w);
  const out: Rect[] = [];
  const at = (x: number, y: number) => out.push({ x, y, width: w, height: h });
  // In the margins, level with the part: the figure stays clear.
  at(frame.x - GAP - w, ys(c.y));
  at(right(frame) + GAP, ys(c.y));
  at(xs(c.x), frame.y - GAP - h);
  at(xs(c.x), bottom(frame) + GAP);
  // Anywhere else down the side margins and along the top and bottom (when level is taken).
  for (let y = bounds.y; y <= bottom(bounds) - h; y += h / 2 + 4) {
    at(frame.x - GAP - w, y);
    at(right(frame) + GAP, y);
  }
  for (let x = bounds.x; x <= right(bounds) - w; x += w / 2) {
    at(x, frame.y - GAP - h);
    // Rows below the figure, as far as the bounds go (a table's notes sit in a band below it).
    for (let y = bottom(frame) + GAP; y <= bottom(bounds) - h; y += h + 10) at(x, y);
  }
  if (box) {
    // Beside the part, on the figure.
    at(c.x - w / 2, box.y - GAP - h);
    at(c.x - w / 2, bottom(box) + GAP);
    at(box.x - GAP - w, c.y - h / 2);
    at(right(box) + GAP, c.y - h / 2);
    at(box.x - w, box.y - GAP - h);
    at(right(box), box.y - GAP - h);
    at(box.x - w, bottom(box) + GAP);
    at(right(box), bottom(box) + GAP);
  }
  // Last resorts: the figure's corners.
  at(frame.x + 8, frame.y + 8);
  at(right(frame) - w - 8, frame.y + 8);
  at(frame.x + 8, bottom(frame) - h - 8);
  at(right(frame) - w - 8, bottom(frame) - h - 8);
  return out;
}

/**
 * The figure of a spec, in screen px: its region's box, each callout's part (the union of its
 * grounding boxes, else its box anchor), and the takeaway. `toDrawing` maps a screen box into
 * the coordinates the plan is made in.
 */
export function figureParts(
  spec: Spec,
  body: FigureBody,
  source: Source | null,
  grounding: GroundingResult[],
  toDrawing: (box: Box) => Rect,
): { frame: Box | null; parts: FigurePart[]; takeaway: { id: string; label: string } | null } {
  const byId = new Map(spec.elements.map((e) => [e.id, e]));
  const selection = (source?.screen_rect as Box | undefined) ?? null;
  const region = source?.regions.find((r) => r.id === body.region);
  const frame = ((region?.box ?? selection) as Box | null | undefined) ?? null;
  // The takeaway is drawn once, as the takeaway, even when it is listed as a callout too.
  const callouts = body.callouts.filter((c) => c.element_id !== body.takeaway);
  const parts = callouts.map(({ element_id: id, marks }) => ({
    id,
    label: byId.get(id)?.label ?? id,
    box: frame ? unionRect(sourceBoxesFor(id, spec, grounding, selection).map(toDrawing)) : null,
    marks: selection ? cellMarks(marks ?? [], selection, toDrawing) : [],
  }));
  const takeaway = body.takeaway ? { id: body.takeaway, label: byId.get(body.takeaway)?.label ?? body.takeaway } : null;
  return { frame, parts, takeaway };
}

const MIN_MARK = 4;

/** A callout's graded cells: their boxes (crop px, like a box anchor) on screen, then in the
 * drawing. A degenerate box or one outside the selection is dropped, never drawn. */
export function cellMarks(
  marks: readonly { box: readonly number[]; grade: Grade }[],
  selection: Box,
  toDrawing: (box: Box) => Rect,
): CellMarkRect[] {
  const [left, top, right, bottom] = selection;
  const out: CellMarkRect[] = [];
  for (const { box, grade } of marks) {
    const [x1, y1, x2, y2] = box as [number, number, number, number];
    if (box.length !== 4 || x2 - x1 < MIN_MARK || y2 - y1 < MIN_MARK) continue;
    if (x1 < 0 || y1 < 0 || x2 > right - left || y2 > bottom - top) continue;
    out.push({ box: toDrawing([x1 + left, y1 + top, x2 + left, y2 + top]), grade });
  }
  return out;
}

export function planFigure(input: FigurePlanInput): FigurePlan {
  const { frame, bounds, fontSize, noteWidth } = input;
  const whole = area(frame);
  const parts = input.parts.map((p) => ({ ...p, box: p.box && area(p.box) < whole * WHOLE ? p.box : null }));

  // The takeaway first: below the figure, else above it, else on its lower edge.
  let takeaway: FigurePlan["takeaway"] = null;
  const taken: Rect[] = [];
  if (input.takeaway) {
    const maxWidth = Math.max(120, Math.min(bounds.width - 16, Math.max(frame.width, 360)));
    const size = { ...measure(input.takeaway.label, fontSize * 1.08, maxWidth) };
    const x = clamp(frame.x + frame.width / 2 - size.width / 2, bounds.x, right(bounds) - size.width);
    const options = [
      { y: bottom(frame) + GAP, inside: false },
      { y: frame.y - GAP - size.height, inside: false },
      { y: bottom(frame) - size.height - 10, inside: true },
    ];
    const pick = options.find((o) => inside({ x, y: o.y, width: size.width, height: size.height }, bounds)) ?? options[2]!;
    takeaway = { id: input.takeaway.id, x, y: pick.y, width: size.width, height: size.height, lines: size.lines, inside: pick.inside };
    taken.push(inflate(takeaway, 6));
  }

  const callouts: PlacedCallout[] = [];
  for (const part of parts) {
    const size = measure(part.label, fontSize, noteWidth);
    const others = parts.filter((p) => p.id !== part.id && p.box).map((p) => p.box!);
    let best: { rect: Rect; score: number } | null = null;
    for (const rect of candidates(frame, part.box, size, bounds)) {
      if (!inside(rect, bounds)) continue;
      // A note goes in a margin whenever one is free (nearest first, so the left margin for a
      // part at the left edge if it has room, else the right); on the figure only as a last
      // resort, and then off the plotted parts.
      let score = 0;
      if (taken.some((t) => overlap(t, rect) > 0)) score += 1e7;
      if (part.box && overlap(inflate(part.box, 2), rect) > 0) score += 1e6;
      if (overlap(frame, rect) > 0) {
        score += 1e5 + (overlap(frame, rect) / area(rect)) * 150;
        score += others.reduce((sum, o) => sum + (overlap(o, rect) / area(rect)) * 4000, 0);
      } else if (right(rect) > frame.x && rect.x < right(frame)) {
        // Above or below the figure: that is where its axis labels, caption and takeaway are.
        // The side margins come first.
        score += 2000;
      }
      const target = part.box ?? frame;
      const near = nearest(rect, centre(target));
      score += Math.hypot(near.x - centre(target).x, near.y - centre(target).y) * 0.6;
      if (!best || score < best.score) best = { rect, score };
    }
    const rect = best?.rect ?? { x: bounds.x, y: bounds.y, ...size };
    taken.push(inflate(rect, 4));
    callouts.push({
      id: part.id,
      box: part.box,
      large: !!part.box && area(part.box) > whole * LARGE,
      note: { ...rect, lines: size.lines },
      onFigure: overlap(frame, rect) > 0,
      arrow: part.box ? arrowBetween(rect, part.box) : null,
      marks: part.marks ?? [],
    });
  }
  return { callouts, takeaway };
}
