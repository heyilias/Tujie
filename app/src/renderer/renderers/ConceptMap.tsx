import { Arrow, ArrowDefs } from "../primitives/Arrow";
import { elementsById } from "../primitives/hover";
import { Node } from "../primitives/Node";
import { boxFor } from "../primitives/textFit";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

const SIZE = { width: 480, height: 380, nodeWidth: 110, nodeHeight: 48 };
/** The fan's gap between its two columns (room for a relation's label). */
const FAN_GAP = 96;
/** The tree: how far the ideas sit right of the centre's, its trunk's x, the gap between rows. */
const TREE_INDENT = 30;
const TRUNK_X = 14;
const TREE_GAP = 34;

/**
 * Ideas and how they relate: the centre idea in the middle, the others on an ellipse around it.
 * Boxes are as big as their labels need (text is never shrunk below MIN_LABEL); the ellipse grows
 * with them.
 */
export function ConceptMap({ spec, body, highlightedId, onHover, room }: RendererProps<"concept_map">) {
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
  const center = body.center && body.nodes.includes(body.center) ? body.center : null;
  const ring = body.nodes.filter((id) => id !== center);
  const positions = new Map<string, { x: number; y: number }>();
  const ellipse = { width: Math.max(SIZE.width, nodeWidth * 3 + 80), height: Math.max(SIZE.height, nodeHeight * 4 + 120) };
  let width = ellipse.width;
  let height = ellipse.height;
  const fanWidth = 20 + nodeWidth + FAN_GAP + nodeWidth + 20;
  // Too narrow for the ellipse (a card beside a wide selection): a fan (the centre idea on the
  // left, the others in a column on the right), or narrower still a tree (the centre on top, the
  // others under it off one trunk). Read top to bottom; the text keeps its size.
  const shape = room && center && room.width < ellipse.width ? (room.width >= fanWidth ? "fan" : "tree") : "ellipse";
  if (shape === "fan" && center) {
    const gapY = 22;
    width = fanWidth;
    height = Math.max(nodeHeight + 40, ring.length * (nodeHeight + gapY) - gapY + 40);
    positions.set(center, { x: 20 + nodeWidth / 2, y: height / 2 });
    ring.forEach((id, i) => positions.set(id, { x: width - 20 - nodeWidth / 2, y: 20 + nodeHeight / 2 + i * (nodeHeight + gapY) }));
  } else if (shape === "tree" && center) {
    width = 20 + TREE_INDENT + nodeWidth + 20;
    positions.set(center, { x: 20 + nodeWidth / 2, y: 20 + nodeHeight / 2 });
    ring.forEach((id, i) =>
      positions.set(id, { x: 20 + TREE_INDENT + nodeWidth / 2, y: 20 + nodeHeight / 2 + (i + 1) * (nodeHeight + TREE_GAP) }),
    );
    height = 20 + (ring.length + 1) * (nodeHeight + TREE_GAP) - TREE_GAP + 20;
  } else {
    const radiusX = width / 2 - nodeWidth / 2 - 8;
    const radiusY = height / 2 - nodeHeight / 2 - 8;
    if (center) positions.set(center, { x: width / 2, y: height / 2 });
    ring.forEach((id, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / ring.length;
      positions.set(id, { x: width / 2 + radiusX * Math.cos(angle), y: height / 2 + radiusY * Math.sin(angle) });
    });
  }

  // Arrows stop at the node's edge, not its centre.
  const edgePoint = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const scale = Math.min(nodeWidth / 2 / Math.abs(dx || 1e-9), nodeHeight / 2 / Math.abs(dy || 1e-9));
    return { x: to.x - dx * Math.min(scale, 1), y: to.y - dy * Math.min(scale, 1) };
  };

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={spec.title} style={{ maxWidth: "100%", height: "auto" }}>
      <ArrowDefs />
      {shape === "tree" && center ? (
        // The trunk, down from the centre idea; each idea off it gets a short arrow, its relation
        // written above it.
        <line
          x1={20 + TRUNK_X}
          y1={20 + nodeHeight}
          x2={20 + TRUNK_X}
          y2={20 + nodeHeight / 2 + ring.length * (nodeHeight + TREE_GAP)}
          stroke={tokens.color.nodeBorder}
          strokeWidth={1.5}
        />
      ) : null}
      {body.edges.map((edge) => {
        const from = positions.get(edge.source);
        const to = positions.get(edge.target);
        if (!from || !to) return null;
        const label = edge.relation_id ? byId.get(edge.relation_id)?.label : null;
        if (shape === "tree" && (edge.source === center || edge.target === center)) {
          const other = edge.source === center ? to : from;
          const left = other.x - nodeWidth / 2;
          const toCentre = edge.target === center;
          return (
            <Arrow
              key={`${edge.source}-${edge.target}`}
              x1={toCentre ? left : 20 + TRUNK_X}
              y1={other.y}
              x2={toCentre ? 20 + TRUNK_X + 2 : left - 3}
              y2={other.y}
              label={label}
              labelId={edge.relation_id}
              labelX={left + 2}
              labelAnchor="start"
              labelY={other.y - nodeHeight / 2 - 6}
              labelWidth={nodeWidth}
              from={edge.source}
              to={edge.target}
            />
          );
        }
        const start = edgePoint(to, from);
        const end = edgePoint(from, to);
        return (
          <Arrow
            key={`${edge.source}-${edge.target}`}
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            label={label}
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
