import type { Element, FlowBody, Spec } from "@shared/contracts";
import { MIN_NOTE, fitLabel } from "../primitives/textFit";
import { ISO, isoLayout } from "./isoLayout";

export interface IsoFlowProps {
  spec: Spec;
  body: FlowBody;
  onHover: (elementId: string | null) => void;
  room?: { width: number; height: number } | null;
  /** No travelling tokens (the user asked for reduced motion). */
  still?: boolean;
}

/** How long a token takes along one wire (ms), and how many ride it at once. */
const TOKEN_MS = 2400;
const TOKENS = 2;

/**
 * An ordered process as a little isometric world, for the board's card: each step is a block
 * in its element's colour (the colour its source lines are marked in on the page), its label
 * under it; connectors run along the floor and tokens travel them, the way the paper says the
 * process runs. Every part keeps the tags the pen and the motion layer find it by
 * (`data-element-id` on a block, `data-edge-from` / `data-edge-to` on a wire, the wire's path
 * first), so it is drawn on, lit and pointed at like any drawing. Pure: props in, SVG out.
 */
export function IsoFlow({ spec, body, onHover, room, still = false }: IsoFlowProps) {
  const byId = new Map<string, Element>(spec.elements.map((element) => [element.id, element]));
  const steps = body.steps.filter((id) => byId.has(id)).map((id) => ({ id, label: byId.get(id)!.label, term: byId.get(id)!.term_en }));
  const scene = isoLayout(steps, body.edges, body.loops ?? [], room);
  const edgeLabel = new Map<string, string>();
  for (const edge of [...body.edges, ...(body.loops ?? [])]) {
    const label = edge.label_id ? byId.get(edge.label_id)?.label : undefined;
    if (label) edgeLabel.set(`${edge.source}->${edge.target}`, label);
  }

  return (
    <svg className="tji" width={scene.width} height={scene.height} viewBox={`0 0 ${scene.width} ${scene.height}`} role="img" aria-label={spec.title} style={{ maxWidth: "100%", height: "auto" }}>
      <defs>
        <marker id="tji-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,1 L9,5 L0,9 z" className="tji-head" />
        </marker>
      </defs>
      {scene.wires.map((wire) => {
        const key = `${wire.from}->${wire.to}`;
        const label = edgeLabel.get(key);
        const edge = [...body.edges, ...(body.loops ?? [])].find((e) => e.source === wire.from && e.target === wire.to);
        const fitted = label ? fitLabel(label, ISO.note, wire.labelWidth, 2, MIN_NOTE) : null;
        const lh = (fitted?.fontSize ?? 0) * 1.2;
        return (
          <g key={key} data-edge-from={wire.from} data-edge-to={wire.to} className={wire.loop ? "tji-wire loop" : "tji-wire"}>
            <path d={wire.d} className="tji-line" markerEnd="url(#tji-arrow)" />
            {!still
              ? Array.from({ length: TOKENS }, (_, i) => (
                  <circle key={i} r={3.4} className="tji-token">
                    <animateMotion dur={`${TOKEN_MS}ms`} begin={`${(-i * TOKEN_MS) / TOKENS}ms`} repeatCount="indefinite" path={wire.d} rotate="auto" />
                  </circle>
                ))
              : null}
            {label && fitted ? (
              <text
                data-element-id={edge?.label_id ?? undefined}
                className="tji-note"
                x={wire.labelAt.x}
                y={wire.labelAt.y - lh * (fitted.lines.length - 1)}
                textAnchor="middle"
                fontSize={fitted.fontSize}
              >
                {fitted.lines.map((line, i) => (
                  <tspan key={i} x={wire.labelAt.x} dy={i === 0 ? 0 : lh}>
                    {line}
                  </tspan>
                ))}
              </text>
            ) : null}
          </g>
        );
      })}
      {scene.blocks.map((block) => {
        const element = byId.get(block.id)!;
        const added = element.kind === "added";
        return (
          <g
            key={block.id}
            data-element-id={block.id}
            className={added ? "tji-step added" : "tji-step"}
            onMouseEnter={() => onHover(block.id)}
            onMouseLeave={() => onHover(null)}
          >
            <ellipse className="tji-floor" cx={block.floor.cx} cy={block.floor.cy} rx={block.floor.rx} ry={block.floor.ry} />
            <ellipse className="tji-ring" cx={block.floor.cx} cy={block.floor.cy} rx={block.floor.rx} ry={block.floor.ry} />
            <g className="tji-block">
              <polygon className="tji-left" points={block.left} />
              <polygon className="tji-right" points={block.right} />
              <polygon className="tji-top" points={block.top} />
              {/* The step's number, lying on the top face. */}
              <text
                className="tji-num"
                transform={`matrix(0.86 0.5 -0.86 0.5 ${block.cx} ${block.cy})`}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={15}
              >
                {block.index + 1}
              </text>
            </g>
            <text className="tji-label" x={block.labelX} y={block.labelY} textAnchor="middle" fontSize={block.label.fontSize}>
              {block.label.lines.map((line, i) => (
                <tspan key={i} x={block.labelX} dy={i === 0 ? 0 : block.lineHeight}>
                  {line}
                </tspan>
              ))}
            </text>
            {block.term ? (
              <text
                className="tji-term"
                x={block.labelX}
                y={block.labelY + block.label.lines.length * block.lineHeight + 2}
                textAnchor="middle"
                fontSize={block.term.fontSize}
              >
                {block.term.lines[0]}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
