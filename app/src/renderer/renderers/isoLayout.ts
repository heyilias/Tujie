// Where an isometric flow's blocks and wires go. The steps keep the flow's snake (flowLayout:
// one row if it fits the room, else rows that turn back); each step is drawn as a block (an
// isometric box: a top and two sides) with its label under it, and each connector runs along the
// floor between two blocks, so a token can travel it. Pure (tests/isoLayout.test.ts).
import type { FlowEdge } from "@shared/contracts";
import { MIN_LABEL, MIN_NOTE, fitLabel, textWidth, type FittedLabel } from "../primitives/textFit";
import { FLOW_GAP, FLOW_PAD, flowLayout, type Room } from "./flowLayout";

/** A block's half width (its top's left-right half diagonal), half depth (2:1 isometric), height. */
export const ISO = { w: 32, h: 16, d: 20, lift: 8, labelGap: 9, rowGap: 22, font: 13, note: 12.1, minCell: 104, maxCell: 150 } as const;

export interface Pt {
  x: number;
  y: number;
}

export interface IsoBlock {
  id: string;
  index: number;
  row: number;
  /** The centre of the block's top face. */
  cx: number;
  cy: number;
  top: string;
  left: string;
  right: string;
  /** The floor under it (an ellipse: centre and radii). */
  floor: { cx: number; cy: number; rx: number; ry: number };
  label: FittedLabel;
  term: FittedLabel | null;
  /** The first label line's baseline centre. */
  labelX: number;
  labelY: number;
  lineHeight: number;
}

export interface IsoWire {
  from: string;
  to: string;
  d: string;
  /** Where the label goes (its last baseline's centre) and how wide it may be. */
  labelAt: Pt;
  labelWidth: number;
  loop: boolean;
}

export interface IsoScene {
  width: number;
  height: number;
  blocks: IsoBlock[];
  wires: IsoWire[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const pts = (list: [number, number][]) => list.map(([x, y]) => `${r1(x)},${r1(y)}`).join(" ");

/** The three faces of a block whose top's centre is (cx, cy). */
export function blockFaces(cx: number, cy: number): { top: string; left: string; right: string } {
  const { w, h, d } = ISO;
  return {
    top: pts([
      [cx, cy - h],
      [cx + w, cy],
      [cx, cy + h],
      [cx - w, cy],
    ]),
    left: pts([
      [cx - w, cy],
      [cx, cy + h],
      [cx, cy + h + d],
      [cx - w, cy + d],
    ]),
    right: pts([
      [cx + w, cy],
      [cx, cy + h],
      [cx, cy + h + d],
      [cx + w, cy + d],
    ]),
  };
}

/**
 * The scene for `steps` (element ids, in order) with their labels, in `room`. Labels are never
 * cut or set below MIN_LABEL: cells widen (up to ISO.maxCell) and rows wrap instead.
 */
export function isoLayout(
  steps: { id: string; label: string; term?: string | null }[],
  edges: FlowEdge[],
  loops: FlowEdge[],
  room?: Room | null,
): IsoScene {
  const n = Math.max(1, steps.length);
  // A cell is as wide as its widest label needs (two lines), within bounds, and narrow enough
  // that three cells fit a row of the room.
  const widest = Math.max(...steps.map((s) => Math.max(textWidth(s.label, ISO.font) / 2 + 12, s.term ? textWidth(s.term, ISO.note) : 0)), 0);
  const perRowMax = room ? Math.floor((room.width - FLOW_PAD * 2 + FLOW_GAP) / Math.min(3, n)) - FLOW_GAP : ISO.maxCell;
  const cell = Math.round(Math.max(ISO.minCell, Math.min(ISO.maxCell, perRowMax, Math.max(widest, ISO.minCell))));
  const labels = steps.map((s) => fitLabel(s.label, ISO.font, cell - 6, 3, MIN_LABEL));
  const terms = steps.map((s) => (s.term ? fitLabel(s.term, ISO.note, cell - 6, 1, MIN_NOTE) : null));
  const lineHeight = ISO.font * 1.2;
  const lines = Math.max(1, ...labels.map((l) => l.lines.length));
  const termRoom = terms.some(Boolean) ? ISO.note + 5 : 0;
  // Room above the block for the lift and an edge label, the block itself, then the label.
  const blockTall = ISO.lift + ISO.h * 2 + ISO.d;
  const cellHeight = Math.ceil(blockTall + ISO.labelGap + lines * lineHeight + termRoom + 4);
  const layout = flowLayout(
    steps.map((s) => s.id),
    { width: cell, height: cellHeight },
    room,
  );

  const blocks: IsoBlock[] = steps.map((s, index) => {
    const p = layout.positions.get(s.id)!;
    const cx = p.x + cell / 2;
    // Rows sit closer than a flat flow's (no labels over the blocks; the turn runs at the side).
    const cy = p.row * (cellHeight + ISO.rowGap) + ISO.lift + ISO.h;
    const faces = blockFaces(cx, cy);
    return {
      id: s.id,
      index,
      row: p.row,
      cx,
      cy,
      ...faces,
      floor: { cx, cy: cy + ISO.h + ISO.d - 2, rx: ISO.w + 8, ry: ISO.h * 0.62 },
      label: labels[index]!,
      term: terms[index]!,
      labelX: cx,
      labelY: cy + ISO.h + ISO.d + ISO.labelGap + ISO.font * 0.85,
      lineHeight,
    };
  });
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const order = new Map(steps.map((s, i) => [s.id, i]));

  const wires: IsoWire[] = [];
  const add = (edge: FlowEdge, loop: boolean) => {
    const a = byId.get(edge.source);
    const b = byId.get(edge.target);
    if (!a || !b || a === b) return;
    // The floor line at a block's side: half way down its side face.
    const side = (blk: IsoBlock, dir: 1 | -1): Pt => ({ x: blk.cx + dir * (ISO.w + 3), y: blk.cy + ISO.d * 0.55 });
    const ia = order.get(a.id)!;
    const ib = order.get(b.id)!;
    const neighbours = Math.abs(ia - ib) === 1;
    if (a.row === b.row && neighbours && !loop) {
      const dir = b.cx >= a.cx ? 1 : -1;
      const s = side(a, dir);
      const e = side(b, dir === 1 ? -1 : 1);
      const ex = e.x - dir * 4;
      const mid = (s.x + ex) / 2;
      wires.push({
        from: a.id,
        to: b.id,
        loop,
        d: `M${r1(s.x)},${r1(s.y)} C${r1(mid)},${r1(s.y + 8)} ${r1(mid)},${r1(e.y + 8)} ${r1(ex)},${r1(e.y)}`,
        labelAt: { x: mid, y: Math.min(s.y, e.y) - 8 },
        labelWidth: Math.max(60, Math.abs(ex - s.x) + 24),
      });
      return;
    }
    if (a.row !== b.row && neighbours && !loop) {
      // The turn to the next row: out of the block on the outer side, down, into the next block.
      const dir: 1 | -1 = a.cx > layout.width / 2 ? 1 : -1;
      const s = side(a, dir);
      const e = side(b, dir);
      const out = dir === 1 ? Math.max(s.x, e.x) + FLOW_GAP * 0.5 : Math.min(s.x, e.x) - FLOW_GAP * 0.5;
      const ex = e.x + dir * 4;
      wires.push({
        from: a.id,
        to: b.id,
        loop,
        d: `M${r1(s.x)},${r1(s.y)} C${r1(out)},${r1(s.y)} ${r1(out)},${r1(e.y)} ${r1(ex)},${r1(e.y)}`,
        labelAt: { x: out + (dir === 1 ? -8 : 8), y: (s.y + e.y) / 2 },
        labelWidth: cell * 0.8,
      });
      return;
    }
    // Anything else (a loop back, a skip): an arc over the blocks, top to top.
    const s = { x: a.cx, y: a.cy - ISO.h - 2 };
    const e = { x: b.cx, y: b.cy - ISO.h - 6 };
    const rise = 26 + Math.min(40, Math.abs(ia - ib) * 8);
    const top = Math.min(s.y, e.y) - rise;
    wires.push({
      from: a.id,
      to: b.id,
      loop: true,
      d: `M${r1(s.x)},${r1(s.y)} C${r1(s.x)},${r1(top)} ${r1(e.x)},${r1(top)} ${r1(e.x)},${r1(e.y)}`,
      labelAt: { x: (s.x + e.x) / 2, y: top + rise * 0.25 - 4 },
      labelWidth: Math.max(80, Math.abs(e.x - s.x) - 20),
    });
  };
  for (const edge of edges) add(edge, false);
  for (const edge of loops) add(edge, true);

  // The scene is trimmed to what is drawn (the flow's layout leaves room for labels over boxes,
  // which blocks do not need): from an arc's label or a block's lifted top to the lowest label.
  const termOf = (b: IsoBlock) => (b.term ? ISO.note + 2 : 0);
  const top = Math.min(...blocks.map((b) => b.cy - ISO.h - ISO.lift), ...wires.filter((w) => w.loop).map((w) => w.labelAt.y - 18)) - 4;
  const bottom = Math.max(...blocks.map((b) => b.labelY + (b.label.lines.length - 1) * b.lineHeight + termOf(b) + 6));
  const shift = -top;
  for (const b of blocks) {
    const moved = blockFaces(b.cx, b.cy + shift);
    Object.assign(b, moved, { cy: b.cy + shift, labelY: b.labelY + shift, floor: { ...b.floor, cy: b.floor.cy + shift } });
  }
  for (const w of wires) {
    w.d = w.d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${x},${r1(Number(y) + shift)}`);
    w.labelAt = { x: w.labelAt.x, y: w.labelAt.y + shift };
  }
  return { width: layout.width, height: Math.ceil(bottom - top), blocks, wires };
}
