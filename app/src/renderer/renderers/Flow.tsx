import type { Element } from "@shared/contracts";
import { Arrow, ArrowDefs } from "../primitives/Arrow";
import { Node } from "../primitives/Node";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** Draws an ordered process left to right. Pure: props in, SVG out. */
export function Flow({ spec, body, highlightedId, onHover }: RendererProps<"flow">) {
  const byId = new Map<string, Element>(spec.elements.map((element) => [element.id, element]));
  const { width, height, gap } = tokens.node;
  const positions = new Map<string, { x: number; y: number }>();
  body.steps.forEach((id, index) => positions.set(id, { x: 20 + index * (width + gap), y: 40 }));
  const svgWidth = 40 + body.steps.length * (width + gap) - gap;

  return (
    <svg width={svgWidth} height={height + 80} role="img" aria-label={spec.title}>
      <ArrowDefs />
      {body.edges.map((edge) => {
        const from = positions.get(edge.source);
        const to = positions.get(edge.target);
        if (!from || !to) return null;
        const label = edge.label_id ? byId.get(edge.label_id)?.label : null;
        return (
          <Arrow
            key={`${edge.source}-${edge.target}`}
            x1={from.x + width}
            y1={from.y + height / 2}
            x2={to.x - 4}
            y2={to.y + height / 2}
            label={label}
            labelId={edge.label_id}
            // Above the row of steps: a label wider than the gap must not cover them.
            labelY={from.y - 10}
            labelWidth={width + gap - 8}
            from={edge.source}
            to={edge.target}
          />
        );
      })}
      {body.steps.map((id) => {
        const element = byId.get(id);
        const position = positions.get(id);
        if (!element || !position) return null;
        return (
          <Node
            key={id}
            element={element}
            x={position.x}
            y={position.y}
            highlighted={highlightedId === id}
            onHover={onHover}
          />
        );
      })}
    </svg>
  );
}
