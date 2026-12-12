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
  /** What notes must keep off besides the figure (the board's card and toolbar). */
  obstacles?: Rect[];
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

/** A side of the figure a column (left, right) or row (below, above) of notes can go on. */
type Side = "left" | "right" | "below" | "above";
const SIDES: Side[] = ["right", "left", "below", "above"];
/** Above and below the figure are its caption, axis labels and takeaway: the side columns first. */
const SIDE_COST: Record<Side, number> = { left: 0, right: 0, below: 40, above: 70 };
/** An arrow that would cross another part costs this much (per part). */
const CROSS_COST = 120;
/** Between two notes (and a note and anything else outside the figure): their sheets add 4 px a side. */
const NOTE_GAP = 16;
/** A note re-wraps down to this width to fit a narrow side margin. */
const MIN_NOTE = 120;

const overlaps = (a: Rect, b: Rect) => overlap(a, b) > 0;

/** The gap between two rectangles (0 when they touch or overlap). */
function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x - right(b), b.x - right(a));
  const dy = Math.max(0, a.y - bottom(b), b.y - bottom(a));
  return Math.hypot(dx, dy);
}

/** Whether the segment p→q passes through `r` (Liang–Barsky). */
function segmentHits(p: { x: number; y: number }, q: { x: number; y: number }, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const edges: [number, number][] = [
    [-dx, p.x - r.x],
    [dx, right(r) - p.x],
    [-dy, p.y - r.y],
    [dy, bottom(r) - p.y],
  ];
  for (const [a, b] of edges) {
    if (a === 0) {
      if (b < 0) return false;
      continue;
    }
    const t = b / a;
    if (a < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * Slide `rect` along one axis (in `dir`) from where it is to the first place it overlaps nothing
 * in `taken` and stays inside `bounds`; null when it runs out of room.
 */
function slide(rect: Rect, axis: "x" | "y", dir: 1 | -1, taken: Rect[], bounds: Rect): Rect | null {
  let r = { ...rect };
  for (let i = 0; i < 200; i++) {
    if (!inside(r, bounds)) return null;
    const hits = taken.filter((t) => overlaps(t, r));
    if (hits.length === 0) return r;
    if (axis === "y") r = { ...r, y: dir > 0 ? Math.max(...hits.map(bottom)) + 0.5 : Math.min(...hits.map((h) => h.y)) - r.height - 0.5 };
    else r = { ...r, x: dir > 0 ? Math.max(...hits.map(right)) + 0.5 : Math.min(...hits.map((h) => h.x)) - r.width - 0.5 };
  }
  return null;
}

interface Pending {
  index: number;
  label: string;
  /** What the note points at: its part, else the whole figure. */
  target: Rect;
  box: Rect | null;
  size: { lines: string[]; width: number; height: number };
}

/** The room beside the figure on a side, across it (a column's width, a row's height). */
function sideRoom(side: Side, frame: Rect, bounds: Rect): number {
  if (side === "left") return frame.x - GAP - bounds.x;
  if (side === "right") return right(bounds) - right(frame) - GAP;
  if (side === "below") return bottom(bounds) - bottom(frame) - GAP;
  return frame.y - GAP - bounds.y;
}

/** The note's size on a side: re-wrapped narrower for a narrow side margin; null if it can't fit. */
function sizeOn(side: Side, item: Pending, frame: Rect, bounds: Rect, fontSize: number) {
  const room = sideRoom(side, frame, bounds);
  if (side === "left" || side === "right") {
    if (item.size.width <= room) return item.size;
    if (room < MIN_NOTE) return null;
    return measure(item.label, fontSize, room - 4);
  }
  return item.size.height <= room ? item.size : null;
}

/** The note's first spot on a side, level with its part (before it slides off what is taken). */
function start(side: Side, size: { width: number; height: number }, target: Rect, frame: Rect, bounds: Rect): Rect {
  const c = centre(target);
  const { width: w, height: h } = size;
  const ys = clamp(c.y - h / 2, bounds.y, bottom(bounds) - h);
  const xs = clamp(c.x - w / 2, bounds.x, right(bounds) - w);
  if (side === "left") return { x: frame.x - GAP - w, y: ys, width: w, height: h };
  if (side === "right") return { x: right(frame) + GAP, y: ys, width: w, height: h };
  if (side === "below") return { x: xs, y: bottom(frame) + GAP, width: w, height: h };
  return { x: xs, y: frame.y - GAP - h, width: w, height: h };
}

/** The nearest free spot for a note on a side (either way along it, or out a row), or null. */
function freeSpot(side: Side, size: { width: number; height: number }, target: Rect, frame: Rect, bounds: Rect, taken: Rect[]): Rect | null {
  const at = start(side, size, target, frame, bounds);
  const column = side === "left" || side === "right";
  const tries = column
    ? [slide(at, "y", 1, taken, bounds), slide(at, "y", -1, taken, bounds)]
    : [slide(at, "x", 1, taken, bounds), slide(at, "x", -1, taken, bounds), slide(at, "y", side === "below" ? 1 : -1, taken, bounds)];
  let best: Rect | null = null;
  for (const r of tries) if (r && (!best || gapBetween(r, target) < gapBetween(best, target))) best = r;
  return best;
}

/** What a note at `rect` costs: how far its arrow goes, and the other parts the arrow crosses. */
function cost(rect: Rect, item: Pending, side: Side, others: Rect[]): number {
  let c = gapBetween(rect, item.target) + SIDE_COST[side];
  if (item.box) {
    const from = nearest(rect, centre(item.box));
    const to = nearest(item.box, centre(rect));
    for (const o of others) if (o !== item.box && !inside(o, item.box) && !inside(item.box, o) && segmentHits(from, to, o)) c += CROSS_COST;
  }
  return c;
}

/**
 * The notes laid out OUTSIDE the figure, in tidy columns (left, right: aligned to the figure's
 * edge) and rows (below, above), each beside its part, in the order of the parts along that side
 * so arrows don't cross. A note that finds no room outside is left out (null), for the caller.
 */
function layoutOutside(items: Pending[], frame: Rect, bounds: Rect, taken: Rect[], fontSize: number, partBoxes: Rect[]): (PlacedText | null)[] {
  const out: (PlacedText | null)[] = items.map(() => null);
  // Each note to the side where its arrow is shortest (on its own, as if the side were empty).
  const choice = items.map((item) => {
    const ranked: { side: Side; cost: number }[] = [];
    for (const side of SIDES) {
      const size = sizeOn(side, item, frame, bounds, fontSize);
      if (!size) continue;
      const spot = freeSpot(side, size, item.target, frame, bounds, taken);
      if (spot) ranked.push({ side, cost: cost(spot, item, side, partBoxes) });
    }
    return ranked.sort((a, b) => a.cost - b.cost).map((r) => r.side);
  });
  const placed: Rect[] = [];
  const blocked = () => [...taken, ...placed.map((p) => inflate(p, NOTE_GAP))];
  const left: Pending[] = [];
  for (const side of SIDES) {
    const column = side === "left" || side === "right";
    const group = items
      .filter((item) => choice[item.index]?.[0] === side)
      .sort((a, b) => (column ? centre(a.target).y - centre(b.target).y : centre(a.target).x - centre(b.target).x));
    // Down the column (along the row) in order: each note level with its part, or just past the last.
    let cursor = -Infinity;
    for (const item of group) {
      const size = sizeOn(side, item, frame, bounds, fontSize)!;
      const at = start(side, size, item.target, frame, bounds);
      let rect: Rect | null;
      if (column) {
        rect = slide({ ...at, y: Math.max(at.y, cursor) }, "y", 1, blocked(), bounds) ?? freeSpot(side, size, item.target, frame, bounds, blocked());
      } else {
        rect = slide({ ...at, x: Math.max(at.x, cursor) }, "x", 1, blocked(), bounds) ?? freeSpot(side, size, item.target, frame, bounds, blocked());
      }
      if (!rect) {
        left.push(item);
        continue;
      }
      cursor = column ? bottom(rect) + NOTE_GAP : right(rect) + NOTE_GAP;
      placed.push(rect);
      out[item.index] = { ...rect, lines: size.lines };
    }
  }
  // A note whose side filled up: the next side with room, wherever it is free.
  for (const item of [...left, ...items.filter((i) => (choice[i.index]?.length ?? 0) === 0)]) {
    for (const side of choice[item.index] ?? []) {
      const size = sizeOn(side, item, frame, bounds, fontSize)!;
      const rect = freeSpot(side, size, item.target, frame, bounds, blocked());
      if (rect) {
        placed.push(rect);
        out[item.index] = { ...rect, lines: size.lines };
        break;
      }
    }
  }
  return out;
}

export function planFigure(input: FigurePlanInput): FigurePlan {
  const { frame, bounds, fontSize, noteWidth } = input;
  const obstacles = (input.obstacles ?? []).map((o) => inflate(o, NOTE_GAP));
  const whole = area(frame);
  const parts = input.parts.map((p) => ({ ...p, box: p.box && area(p.box) < whole * WHOLE ? p.box : null }));
  const partBoxes = parts.flatMap((p) => (p.box ? [p.box] : []));

  // The notes first, outside the figure wherever there is room: the figure stays clear.
  const items: Pending[] = parts.map((p, index) => ({ index, label: p.label, target: p.box ?? frame, box: p.box, size: measure(p.label, fontSize, noteWidth) }));
  const outside = layoutOutside(items, frame, bounds, [inflate(frame, GAP - 2), ...obstacles], fontSize, partBoxes);
  const taken: Rect[] = [...obstacles, ...outside.flatMap((r) => (r ? [inflate(r, 4)] : []))];

  // The takeaway: below the figure (past any notes there), else above it, else on its lower edge.
  let takeaway: FigurePlan["takeaway"] = null;
  if (input.takeaway) {
    const maxWidth = Math.max(120, Math.min(bounds.width - 16, Math.max(frame.width, 360)));
    const size = { ...measure(input.takeaway.label, fontSize * 1.08, maxWidth) };
    const x = clamp(frame.x + frame.width / 2 - size.width / 2, bounds.x, right(bounds) - size.width);
    const at = (y: number) => ({ x, y, width: size.width, height: size.height });
    // Clear of the notes by a little more: the takeaway sits on a sheet with a wider margin.
    const blocked = [inflate(frame, GAP - 2), ...taken.map((t) => inflate(t, 8))];
    const below = slide(at(bottom(frame) + GAP), "y", 1, blocked, bounds);
    const above = below ? null : slide(at(frame.y - GAP - size.height), "y", -1, blocked, bounds);
    const pick = below ?? above;
    const rect = pick ?? at(bottom(frame) - size.height - 10);
    takeaway = { id: input.takeaway.id, ...rect, lines: size.lines, inside: !pick };
    taken.push(inflate(rect, 6));
  }

  const callouts: PlacedCallout[] = [];
  for (const [i, part] of parts.entries()) {
    const out = outside[i] ?? null;
    let rect: Rect | null = out ? { x: out.x, y: out.y, width: out.width, height: out.height } : null;
    let lines = out?.lines ?? [];
    if (!rect) {
      // No room outside (the selection fills the screen): on the figure, as before, off the
      // other notes and the parts.
      const size = items[i]!.size;
      lines = size.lines;
      const others = parts.filter((p) => p.id !== part.id && p.box).map((p) => p.box!);
      let best: { rect: Rect; score: number } | null = null;
      for (const r of candidates(frame, part.box, size, bounds)) {
        if (!inside(r, bounds)) continue;
        let score = 0;
        if (taken.some((t) => overlap(t, r) > 0)) score += 1e7;
        if (part.box && overlap(inflate(part.box, 2), r) > 0) score += 1e6;
        if (overlap(frame, r) > 0) {
          score += 1e5 + (overlap(frame, r) / area(r)) * 150;
          score += others.reduce((sum, o) => sum + (overlap(o, r) / area(r)) * 4000, 0);
        } else if (right(r) > frame.x && r.x < right(frame)) {
          score += 2000;
        }
        const target = part.box ?? frame;
        const near = nearest(r, centre(target));
        score += Math.hypot(near.x - centre(target).x, near.y - centre(target).y) * 0.6;
        if (!best || score < best.score) best = { rect: r, score };
      }
      rect = best?.rect ?? { x: bounds.x, y: bounds.y, width: size.width, height: size.height };
    }
    taken.push(inflate(rect, 4));
    callouts.push({
      id: part.id,
      box: part.box,
      large: !!part.box && area(part.box) > whole * LARGE,
      note: { ...rect, lines },
      onFigure: overlap(frame, rect) > 0,
      arrow: part.box ? arrowBetween(rect, part.box) : null,
      marks: part.marks ?? [],
    });
  }
  return { callouts, takeaway };
}
