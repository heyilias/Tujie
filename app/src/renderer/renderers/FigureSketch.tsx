// The pen marks of a figure tour (see figurePlan): each part outlined, its note, an arrow from the
// note to the part, then the takeaway, underlined. SVG children only, so the panel draws them
// over a copy of the figure and the board over the real one. Each callout is one tagged group,
// so the narration reveals it (panel) or draws it stroke by stroke (board) like any element.
import { hoverProps } from "../primitives/hover";
import { tokens } from "../theme/tokens";
import type { FigurePlan, PlacedText } from "./figurePlan";

interface FigureSketchProps {
  plan: FigurePlan;
  fontSize: number;
  highlightedId: string | null;
  onHover: (elementId: string | null) => void;
}

const LINE = 1.25;

function Lines({ text, fontSize, fill, weight }: { text: PlacedText; fontSize: number; fill: string; weight?: number }) {
  const x = text.x + 2;
  return (
    <text x={x} y={text.y + fontSize + 1} fontSize={fontSize} fill={fill} fontWeight={weight} fontFamily={tokens.glass.handwriting}>
      {text.lines.map((line, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 0 : fontSize * LINE}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

export function FigureSketch({ plan, fontSize, highlightedId, onHover }: FigureSketchProps) {
  const pen = tokens.color.added;
  return (
    <>
      {plan.callouts.map((callout) => {
        const lit = highlightedId === callout.id;
        return (
          <g key={callout.id} {...hoverProps(callout.id, onHover)} style={{ cursor: "default" }}>
            {callout.box ? (
              <rect
                x={callout.box.x - 3}
                y={callout.box.y - 3}
                width={callout.box.width + 6}
                height={callout.box.height + 6}
                rx={7}
                fill={lit ? tokens.color.highlightFill : "none"}
                stroke={tokens.color.highlight}
                strokeWidth={lit ? 3 : callout.large ? 1.4 : 2.2}
                strokeDasharray={callout.large && !lit ? "7 6" : undefined}
                opacity={callout.large && !lit ? 0.75 : undefined}
              />
            ) : null}
            {callout.arrow ? (
              <>
                <path d={callout.arrow.path} fill="none" stroke={pen} strokeWidth={1.8} strokeLinecap="round" />
                <path d={callout.arrow.head} fill="none" stroke={pen} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
              </>
            ) : null}
            {callout.onFigure ? (
              <rect
                data-paper=""
                x={callout.note.x - 4}
                y={callout.note.y - 2}
                width={callout.note.width + 8}
                height={callout.note.height + 4}
                rx={6}
                fill={tokens.glass.paper}
              />
            ) : null}
            <Lines text={callout.note} fontSize={fontSize} fill={pen} />
          </g>
        );
      })}
      {plan.takeaway ? (
        <g {...hoverProps(plan.takeaway.id, onHover)}>
          {plan.takeaway.inside ? (
            <rect
              data-paper=""
              x={plan.takeaway.x - 8}
              y={plan.takeaway.y - 4}
              width={plan.takeaway.width + 16}
              height={plan.takeaway.height + 8}
              rx={8}
              fill={tokens.glass.paper}
            />
          ) : null}
          <Lines text={plan.takeaway} fontSize={fontSize * 1.08} fill={tokens.color.ink} weight={600} />
          <path
            d={`M${plan.takeaway.x} ${plan.takeaway.y + plan.takeaway.height + 2} q ${plan.takeaway.width / 2} 5 ${plan.takeaway.width} 0`}
            fill="none"
            stroke={tokens.color.highlight}
            strokeWidth={2.4}
            strokeLinecap="round"
          />
        </g>
      ) : null}
    </>
  );
}
