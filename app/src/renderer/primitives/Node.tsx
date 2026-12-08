import type { Element } from "@shared/contracts";
import { tokens } from "../theme/tokens";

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
      <text
        x={x + width / 2}
        y={y + height / 2 - (element.term_en ? 6 : 0)}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={tokens.font.size.body}
        fill={tokens.color.ink}
      >
        {element.label}
      </text>
      {element.term_en ? (
        <text
          x={x + width / 2}
          y={y + height / 2 + 12}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={tokens.font.size.small}
          fill={tokens.color.muted}
        >
          {element.term_en}
        </text>
      ) : null}
    </g>
  );
}
