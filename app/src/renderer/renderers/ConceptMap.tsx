import { Arrow, ArrowDefs } from "../primitives/Arrow";
import { elementsById } from "../primitives/hover";
import { Node } from "../primitives/Node";
import { boxFor } from "../primitives/textFit";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

const SIZE = { width: 480, height: 380, nodeWidth: 110, nodeHeight: 48 };

/**
 * Ideas and how they relate: the centre idea in the middle, the others on an ellipse around it.
 * Boxes are as big as their labels need (text is never shrunk below MIN_LABEL); the ellipse grows
 * with them.
 */
export function ConceptMap({ spec, body, highlightedId, onHover }: RendererProps<"concept_map">) {
  const byId = elementsById(spec);
  const box = boxFor(
    body.nodes.flatMap((id) => {
      const e = byId.get(id);
      return e ? [{ label: e.label, term: e.term_en }] : [];
    }),
    tokens.font.size.body,
    tokens.font.size.small,
    SIZE.nodeWidth,
    SIZE.nodeHeight,
  );
  const nodeWidth = box.width;
  const nodeHeight = box.height;
  const width = Math.max(SIZE.width, nodeWidth * 3 + 80);
  const height = Math.max(SIZE.height, nodeHeight * 4 + 120);
  const center = body.center && body.nodes.includes(body.center) ? body.center : null;
  const ring = body.nodes.filter((id) => id !== center);
  const radiusX = width / 2 - nodeWidth / 2 - 8;
  const radiusY = height / 2 - nodeHeight / 2 - 8;

  const positions = new Map<string, { x: number; y: number }>();
  if (center) positions.set(center, { x: width / 2, y: height / 2 });
  ring.forEach((id, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / ring.length;
    positions.set(id, { x: width / 2 + radiusX * Math.cos(angle), y: height / 2 + radiusY * Math.sin(angle) });
  });

  // Arrows stop at the node's edge, not its centre.
  const edgePoint = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const scale = Math.min(nodeWidth / 2 / Math.abs(dx || 1e-9), nodeHeight / 2 / Math.abs(dy || 1e-9));
    return { x: to.x - dx * Math.min(scale, 1), y: to.y - dy * Math.min(scale, 1) };
  };

  return (
    <svg width={width} height={height} role="img" aria-label={spec.title} style={{ maxWidth: "100%" }}>
      <ArrowDefs />
      {body.edges.map((edge) => {
        const from = positions.get(edge.source);
        const to = positions.get(edge.target);
        if (!from || !to) return null;
        const start = edgePoint(to, from);
        const end = edgePoint(from, to);
        return (
          <Arrow
            key={`${edge.source}-${edge.target}`}
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            label={edge.relation_id ? byId.get(edge.relation_id)?.label : null}
            labelId={edge.relation_id}
            from={edge.source}
            to={edge.target}
          />
        );
      })}
      {body.nodes.map((id) => {
        const element = byId.get(id);
        const position = positions.get(id);
        if (!element || !position) return null;
        return (
          <Node
            key={id}
            element={element}
            x={position.x - nodeWidth / 2}
            y={position.y - nodeHeight / 2}
            width={nodeWidth}
            height={nodeHeight}
            highlighted={highlightedId === id}
            onHover={onHover}
          />
        );
      })}
    </svg>
  );
}
