// Where a flow's steps go: one row if it fits the room, else a snake (row 1 left to right, a turn
// down, row 2 right to left, ...), one step a row in a narrow room. The text is never made smaller
// to fit: the layout changes instead. Pure (tests/flowLayout.test.ts).
import type { BoxSize } from "../primitives/textFit";

export interface Room {
  width: number;
  height: number;
}

export interface FlowPoint {
  x: number;
  y: number;
  row: number;
}

export interface FlowLayout {
  width: number;
  height: number;
  /** Steps per row (the last row may have fewer). */
  perRow: number;
  rows: number;
  positions: Map<string, FlowPoint>;
}

/** Side padding, the room above the first row for edge labels, the gaps between steps and rows. */
export const FLOW_PAD = 20;
export const FLOW_TOP = 40;
export const FLOW_GAP = 36;
export const FLOW_ROW_GAP = 46;

export function flowLayout(steps: string[], box: BoxSize, room?: Room | null): FlowLayout {
  const n = Math.max(1, steps.length);
  const fit = room ? Math.floor((room.width - FLOW_PAD * 2 + FLOW_GAP) / (box.width + FLOW_GAP)) : n;
  let perRow = Math.max(1, Math.min(n, fit));
  const rows = Math.ceil(n / perRow);
  // Balanced rows (5 in a room for 4 → 3 + 2, not 4 + 1).
  perRow = Math.ceil(n / rows);
  const positions = new Map<string, FlowPoint>();
  steps.forEach((id, i) => {
    const row = Math.floor(i / perRow);
    const k = i % perRow;
    // Odd rows run back, right to left, from under the end of the row above.
    const col = row % 2 === 1 ? perRow - 1 - k : k;
    positions.set(id, {
      x: FLOW_PAD + col * (box.width + FLOW_GAP),
      y: FLOW_TOP + row * (box.height + FLOW_ROW_GAP),
      row,
    });
  });
  return {
    perRow,
    rows,
    positions,
    width: FLOW_PAD * 2 + perRow * (box.width + FLOW_GAP) - FLOW_GAP,
    height: FLOW_TOP + rows * box.height + (rows - 1) * FLOW_ROW_GAP + 40,
  };
}
