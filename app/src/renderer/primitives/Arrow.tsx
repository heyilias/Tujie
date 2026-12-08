import { tokens } from "../theme/tokens";

export interface ArrowProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string | null;
  /** The element the label stands for, so the narration can reveal it. */
  labelId?: string | null;
  /** Where the label's baseline goes (default: just above the arrow). */
  labelY?: number;
  /** The elements it connects, so the board can draw it after them. */
  from?: string;
  to?: string;
}

export function ArrowDefs() {
  return (
    <defs>
      <marker id="tujie-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
        <path d="M0,0 L10,5 L0,10 z" fill={tokens.color.nodeBorder} />
      </marker>
    </defs>
  );
}

export function Arrow({ x1, y1, x2, y2, label, labelId, labelY, from, to }: ArrowProps) {
  return (
    <g data-edge-from={from} data-edge-to={to}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={tokens.color.nodeBorder} strokeWidth={1.5} markerEnd="url(#tujie-arrow)" />
      {label ? (
        <text
          data-element-id={labelId ?? undefined}
          x={(x1 + x2) / 2}
          y={labelY ?? Math.min(y1, y2) - 6}
          textAnchor="middle"
          fontSize={tokens.font.size.small}
          fill={tokens.color.added}
        >
          {label}
        </text>
      ) : null}
    </g>
  );
}
