import { tokens } from "../theme/tokens";
import { MIN_NOTE, fitLabel } from "./textFit";

export interface ArrowProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label?: string | null;
  /** The element the label stands for, so the narration can reveal it. */
  labelId?: string | null;
  /** Where the label's (last) baseline goes (default: just above the arrow). */
  labelY?: number;
  /** The label's room: wider labels wrap to two lines, then shrink; they are never cut. */
  labelWidth?: number;
  /** Where the label goes across (default: the arrow's middle), and which side of it. */
  labelX?: number;
  labelAnchor?: "middle" | "start" | "end";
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

export function Arrow({ x1, y1, x2, y2, label, labelId, labelY, labelWidth, labelX, labelAnchor = "middle", from, to }: ArrowProps) {
  const room = labelWidth ?? Math.max(90, Math.hypot(x2 - x1, y2 - y1) + 40);
  const fitted = label ? fitLabel(label, Math.max(tokens.font.size.small, MIN_NOTE), room, 2, MIN_NOTE) : null;
  const lineHeight = (fitted?.fontSize ?? 0) * 1.2;
  const x = labelX ?? (x1 + x2) / 2;
  const y = labelY ?? Math.min(y1, y2) - 6;
  return (
    <g data-edge-from={from} data-edge-to={to}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={tokens.color.nodeBorder} strokeWidth={1.5} markerEnd="url(#tujie-arrow)" />
      {label && fitted ? (
        <text
          data-element-id={labelId ?? undefined}
          x={x}
          y={y - lineHeight * (fitted.lines.length - 1)}
          textAnchor={labelAnchor}
          fontSize={fitted.fontSize}
          fill={tokens.color.added}
        >
          {fitted.lines.length === 1
            ? label
            : fitted.lines.map((line, i) => (
                <tspan key={i} x={x} dy={i === 0 ? 0 : lineHeight}>
                  {line}
                </tspan>
              ))}
        </text>
      ) : null}
    </g>
  );
}
