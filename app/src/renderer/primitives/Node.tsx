import type { Element } from "@shared/contracts";
import { tokens } from "../theme/tokens";
import { fitLabel } from "./textFit";

/** The label's inset from the box's sides (px). */
const LABEL_PAD = 7;

export interface NodeProps {
  element: Element;
  x: number;
  y: number;
  width?: number;
  height?: number;
  highlighted?: boolean;
  onHover?: (elementId: string | null) => void;
}

/** One labelled box. `kind: "added"` elements are drawn dashed, everywhere, by this primitive. */
export function Node({
  element,
  x,
  y,
  width = tokens.node.width,
  height = tokens.node.height,
  highlighted = false,
  onHover,
}: NodeProps) {
  const added = element.kind === "added";
  // The label is never cut: wrapped to two lines inside the box, then set smaller if need be;
  // the English term (if any) goes under it on one line.
  const inner = width - LABEL_PAD * 2;
  const label = fitLabel(element.label, tokens.font.size.body, inner, 2, 9);
  const term = element.term_en ? fitLabel(element.term_en, tokens.font.size.small, inner, 1, 7) : null;
  const lineHeight = label.fontSize * 1.15;
  const termHeight = term ? term.fontSize + 4 : 0;
  const top = y + height / 2 - (label.lines.length * lineHeight + termHeight) / 2;
  const cx = x + width / 2;
  return (
    <g
      data-element-id={element.id}
      onMouseEnter={() => onHover?.(element.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={tokens.node.radius}
        fill={highlighted ? tokens.color.speaking : tokens.color.node}
        stroke={highlighted ? tokens.color.highlight : added ? tokens.color.added : tokens.color.nodeBorder}
        strokeDasharray={added ? "6 4" : undefined}
        strokeWidth={highlighted ? 2.5 : 1.5}
      />
      <text x={cx} textAnchor="middle" dominantBaseline="middle" fontSize={label.fontSize} fill={tokens.color.ink}>
        {label.lines.map((line, i) => (
          <tspan key={i} x={cx} y={top + lineHeight * (i + 0.5)}>
            {line}
          </tspan>
        ))}
      </text>
      {term ? (
        <text
          x={cx}
          y={top + label.lines.length * lineHeight + termHeight / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={term.fontSize}
          fill={tokens.color.muted}
        >
          {term.lines[0]}
        </text>
      ) : null}
    </g>
  );
}
