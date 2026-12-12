import type { Element } from "@shared/contracts";
import { Arrow, ArrowDefs } from "../primitives/Arrow";
import { Node } from "../primitives/Node";
import { boxFor } from "../primitives/textFit";
import { tokens } from "../theme/tokens";
import { FLOW_GAP, FLOW_PAD, flowLayout } from "./flowLayout";
import type { RendererProps } from "./types";

/**
 * Draws an ordered process: left to right, wrapped into rows (a snake) when `room` is narrower
 * than one row. Boxes are as wide as their labels need. Pure: props in, SVG out.
 */
export function Flow({ spec, body, highlightedId, onHover, room }: RendererProps<"flow">) {
  const byId = new Map<string, Element>(spec.elements.map((element) => [element.id, element]));
  const steps = body.steps.filter((id) => byId.has(id));
  // Boxes widen for long labels, but not past the width that keeps three steps a row in the room
  // (a third line in a box costs less height than another row).
  const minWidth = tokens.node.width;
  const perRowWidth = room ? Math.floor((room.width - FLOW_PAD * 2 + FLOW_GAP) / Math.min(3, Math.max(1, steps.length))) - FLOW_GAP : minWidth * 2;
  const box = boxFor(
    steps.map((id) => ({ label: byId.get(id)!.label, term: byId.get(id)!.term_en })),
    tokens.font.size.body,
    tokens.font.size.small,
    minWidth,
    tokens.node.height,
    Math.max(minWidth, Math.min(minWidth * 2, perRowWidth)),
  );
  const layout = flowLayout(steps, box, room);
  const { width, height } = box;

  return (
    <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={spec.title} style={{ maxWidth: "100%", height: "auto" }}>
      <ArrowDefs />
      {body.edges.map((edge) => {
        const from = layout.positions.get(edge.source);
        const to = layout.positions.get(edge.target);
        if (!from || !to) return null;
        const label = edge.label_id ? byId.get(edge.label_id)?.label : null;
        const key = `${edge.source}-${edge.target}`;
        if (from.row === to.row) {
          const forward = to.x >= from.x;
          return (
            <Arrow
              key={key}
              x1={forward ? from.x + width : from.x}
              y1={from.y + height / 2}
              x2={forward ? to.x - 4 : to.x + width + 4}
              y2={to.y + height / 2}
              label={label}
              labelId={edge.label_id}
              // Above the row of steps: a label wider than the gap must not cover them.
              labelY={from.y - 10}
              labelWidth={width + FLOW_GAP - 8}
              from={edge.source}
              to={edge.target}
            />
          );
        }
        // A turn to the next row: down from the box's bottom, the label beside the line, inward.
        const down = to.y > from.y;
        const x1 = from.x + width / 2;
        const x2 = to.x + width / 2;
        const inward = x1 > layout.width / 2 ? "end" : "start";
        return (
          <Arrow
            key={key}
            x1={x1}
            y1={down ? from.y + height : from.y}
            x2={x2}
            y2={down ? to.y - 4 : to.y + height + 4}
            label={label}
            labelId={edge.label_id}
            labelX={inward === "end" ? x1 - 10 : x1 + 10}
            labelAnchor={inward}
            labelY={(down ? from.y + height + to.y : from.y + to.y + height) / 2 + 4}
            labelWidth={width}
            from={edge.source}
            to={edge.target}
          />
        );
      })}
      {steps.map((id) => {
        const element = byId.get(id)!;
        const position = layout.positions.get(id)!;
        return (
          <Node
            key={id}
            element={element}
            x={position.x}
            y={position.y}
            width={width}
            height={height}
            highlighted={highlightedId === id}
            onHover={onHover}
          />
        );
      })}
    </svg>
  );
}
