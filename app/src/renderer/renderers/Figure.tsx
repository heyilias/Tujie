// A figure, chart or diagram in the selection, explained as a guided tour drawn over it: each
// callout outlines its part, with a short handwritten note and an arrow, in narration order,
// then the takeaway. In the panel the tour is drawn over a small copy of the selection (when
// there is one; else a plain frame); the board draws the same tour over the real figure.
import { useId } from "react";
import type { Box } from "@shared/ipc/channels";
import { tokens } from "../theme/tokens";
import { FigureSketch } from "./FigureSketch";
import { figureParts, planFigure } from "./figurePlan";
import type { RendererProps } from "./types";

/** The figure's width in the panel; the margins around it take the notes. */
const FRAME_WIDTH = 300;
const SIDE = 66;
const TOP = 46;
const BELOW = 96;
const FONT = 12.5;

const KIND: Record<string, string> = {
  line_chart: "line chart",
  bar_chart: "bar chart",
  scatter: "scatter plot",
  heatmap: "heatmap",
  diagram: "diagram",
  image: "image",
};

export function Figure({ spec, body, source, highlightedId, onHover, grounding, picture }: RendererProps<"figure">) {
  const clipId = `tj-fig-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // The figure's region (screen px) sets the scale; without one a plain 3:2 frame stands in.
  const regionBox = (source?.regions.find((r) => r.id === body.region)?.box ?? source?.screen_rect ?? null) as Box | null;
  const [rx1, ry1, rx2, ry2] = regionBox ?? [0, 0, 300, 200];
  const k = FRAME_WIDTH / Math.max(1, rx2 - rx1);
  const frame = { x: SIDE, y: TOP, width: FRAME_WIDTH, height: Math.max(80, (ry2 - ry1) * k) };
  const toDrawing = ([x1, y1, x2, y2]: Box) => ({
    x: frame.x + (x1 - rx1) * k,
    y: frame.y + (y1 - ry1) * k,
    width: (x2 - x1) * k,
    height: (y2 - y1) * k,
  });
  const { parts, takeaway } = figureParts(spec, body, source, grounding ?? [], toDrawing);
  const width = FRAME_WIDTH + SIDE * 2;
  const bounds = { x: 4, y: 4, width: width - 8, height: frame.y + frame.height + BELOW - 8 };
  const plan = planFigure({ frame, bounds, parts, takeaway, fontSize: FONT, noteWidth: 128 });
  const bottom = Math.max(
    frame.y + frame.height,
    ...plan.callouts.map((c) => c.note.y + c.note.height),
    plan.takeaway ? plan.takeaway.y + plan.takeaway.height + 6 : 0,
  );
  const shown = picture && regionBox ? toDrawing(picture.box) : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${Math.ceil(bottom + 8)}`}
      width={width}
      style={{ maxWidth: "100%", height: "auto", overflow: "visible" }}
      role="img"
      aria-label={spec.title}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={6} />
        </clipPath>
      </defs>
      {picture && shown ? (
        <image
          href={picture.url}
          x={shown.x}
          y={shown.y}
          width={shown.width}
          height={shown.height}
          preserveAspectRatio="none"
          clipPath={`url(#${clipId})`}
        />
      ) : (
        <>
          <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={6} fill={tokens.color.subtle} />
          <text x={frame.x + frame.width / 2} y={frame.y + frame.height / 2} textAnchor="middle" fontSize={11} fill={tokens.color.muted}>
            {KIND[body.figure_kind ?? ""] ?? "figure"}
          </text>
        </>
      )}
      <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx={6} fill="none" stroke={tokens.color.line} />
      <FigureSketch plan={plan} fontSize={FONT} highlightedId={highlightedId} onHover={onHover} />
    </svg>
  );
}
