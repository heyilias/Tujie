import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import { elementStyle, elementsById, hoverProps } from "../primitives/hover";
import { MIN_NOTE } from "../primitives/textFit";
import { tokens } from "../theme/tokens";
import { renderLatex } from "./formula/latex";
import { compileSafe, formatNumber, prettyExpression, samplePlot } from "./formula/safeExpression";
import type { RendererProps } from "./types";

const PLOT = { width: 440, height: 180, pad: 32 };
/** The narrowest the equation and its sliders may be when the plot sits beside them. */
const SIDE_COLUMN_MIN = 400;
/** Under the equation on a card, the plot is shorter, so the whole explanation fits without scrolling. */
const STACKED_PLOT_HEIGHT = 124;

/** The plot goes beside the equation only when both fit side by side; else below it. */
export function plotBeside(room: { width: number } | null | undefined): boolean {
  return !!room && room.width >= SIDE_COLUMN_MIN + 24 + PLOT.width;
}

/** A live formula: one slider per variable, the result, and an optional plot. */
export function Formula({ spec, body, highlightedId, onHover, room }: RendererProps<"formula">) {
  const byId = elementsById(spec);
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(body.variables.map((variable) => [variable.symbol, variable.default])),
  );
  const compiled = useMemo(() => {
    try {
      return { fn: compileSafe(body.expression, body.variables.map((v) => v.symbol)), error: null };
    } catch (error) {
      return { fn: null, error: error instanceof Error ? error.message : String(error) };
    }
  }, [body.expression, body.variables]);

  const latexHtml = useMemo(() => renderLatex(body.latex), [body.latex]);

  const result = compiled.fn ? compiled.fn(values) : Number.NaN;
  const resultElement = body.result_element_id ? byId.get(body.result_element_id) : undefined;
  const plotVariable = body.plot ? body.variables.find((v) => v.symbol === body.plot?.x) : undefined;

  return (
    <div style={{ fontSize: tokens.font.size.body }} data-layout={plotBeside(room) ? "side" : "stack"}>
      <div
        style={{
          fontFamily: "Cambria Math, 'Times New Roman', serif",
          fontSize: 22,
          textAlign: "center",
          padding: tokens.space.m,
          background: tokens.color.subtle,
          borderRadius: tokens.radius,
        }}
      >
        {latexHtml ? (
          // KaTeX output (see formula/latex.ts); the plain expression below is the fallback.
          <FitWidth>
            <div className="tujie-latex" dangerouslySetInnerHTML={{ __html: latexHtml }} />
          </FitWidth>
        ) : (
          <>
            {resultElement ? <span>{resultElement.label.split(" ").at(-1)} = </span> : null}
            {prettyExpression(body.expression)}
          </>
        )}
      </div>

      {compiled.error ? (
        <p role="alert" style={{ color: tokens.color.error }}>
          {t(spec.language, "unsupported")} ({compiled.error})
        </p>
      ) : null}

      <div style={{ display: "grid", gap: tokens.space.s, marginTop: tokens.space.m }}>
        {body.variables.map((variable) => {
          const element = byId.get(variable.element_id);
          return (
            <label
              key={variable.symbol}
              {...hoverProps(variable.element_id, onHover)}
              style={{
                ...elementStyle(element, highlightedId === variable.element_id),
                display: "grid",
                // Flexible, so a narrow card squeezes the slider instead of running past its edge.
                gridTemplateColumns: "minmax(0, 140px) minmax(48px, 1fr) auto",
                alignItems: "center",
                gap: tokens.space.s,
                padding: "2px 4px",
              }}
            >
              <span>
                {element?.label ?? variable.symbol}
                {element?.term_en ? <span style={{ color: tokens.color.muted }}> ({element.term_en})</span> : null}
              </span>
              <input
                style={{ width: "100%", minWidth: 0 }}
                type="range"
                min={variable.min}
                max={variable.max}
                step={variable.step ?? (variable.max - variable.min) / 100}
                value={values[variable.symbol] ?? variable.default}
                onChange={(event) => setValues((current) => ({ ...current, [variable.symbol]: Number(event.target.value) }))}
              />
              <span style={{ fontFamily: tokens.font.mono, textAlign: "right" }}>
                {formatNumber(values[variable.symbol] ?? variable.default)} {variable.unit ?? ""}
              </span>
            </label>
          );
        })}
      </div>

      <p
        {...(body.result_element_id ? hoverProps(body.result_element_id, onHover) : {})}
        style={{
          ...elementStyle(resultElement, highlightedId === body.result_element_id),
          fontSize: tokens.font.size.title,
          margin: `${tokens.space.m}px 0`,
          padding: "2px 4px",
        }}
      >
        {resultElement?.label ?? t(spec.language, "result")} = <strong>{formatNumber(result)}</strong>
      </p>

      {compiled.fn && plotVariable && body.plot ? (
        <Plot
          height={plotBeside(room) || !room ? PLOT.height : STACKED_PLOT_HEIGHT}
          points={samplePlot(compiled.fn, values, plotVariable.symbol, plotVariable.min, plotVariable.max, body.plot.points ?? 100)}
          current={{ x: values[plotVariable.symbol] ?? plotVariable.default, y: result }}
          xLabel={byId.get(plotVariable.element_id)?.label ?? plotVariable.symbol}
          yLabel={resultElement?.label ?? "y"}
        />
      ) : null}
    </div>
  );
}

/** The smallest an equation is shrunk to fit (of its set size); past it, its own box scrolls. */
export const MIN_EQUATION_SCALE = 0.5;

/** The zoom that makes content `natural` px wide fit `available` px: never larger than 1. */
export function fitScale(available: number, natural: number, min = MIN_EQUATION_SCALE): number {
  if (!(available > 0) || !(natural > 0) || natural <= available) return 1;
  return Math.max(min, Math.floor((available / natural) * 100) / 100);
}

/**
 * Shrinks a one-line equation to the width it is given, instead of running past the card's
 * edge. The equation is never wrapped (that breaks it); it is zoomed, from its natural width.
 */
function FitWidth({ children }: { children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const scaleRef = useRef(1);
  // The equation's natural width: the box asks for it (so the card is laid out for the full
  // equation), and is held to its container (so it never pushes the card wide).
  const [natural, setNatural] = useState<number | null>(null);
  useLayoutEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (!box || !content) return;
    const fit = () => {
      // Layout sizes, not screen rects: the card's drawing-in animation (transforms) must not
      // count. The box's width is in its own px; the equation's (inside the zoom) is its
      // natural width in the same px, whatever zoom it has now.
      const applied = Number(content.style.zoom) || 1;
      const available = box.clientWidth - 4; // a hair of room for rounding
      const natural = (content.firstElementChild as HTMLElement | null)?.scrollWidth ?? content.scrollWidth;
      setNatural((current) => (current === natural ? current : natural));
      const next = fitScale(available, natural);
      if (next !== applied) {
        content.style.zoom = String(next);
        scaleRef.current = next;
        setScale(next);
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    observer.observe(content); // the maths font can arrive after the first layout
    return () => observer.disconnect();
  }, [children]);
  return (
    // Fitted, nothing overflows (and a hidden/auto overflow would add a vertical scrollbar for the
    // tall brackets). Only an equation too long even at the smallest scale scrolls sideways.
    <div
      ref={outer}
      style={{ minWidth: 0, maxWidth: "100%", width: natural ? natural + 4 : undefined, marginInline: "auto", ...(scale <= MIN_EQUATION_SCALE ? { overflowX: "auto", overflowY: "hidden" } : { overflow: "visible" }) }}
    >
      <div ref={inner} style={{ display: "inline-block", whiteSpace: "nowrap", zoom: scale }}>
        {children}
      </div>
    </div>
  );
}

interface PlotProps {
  height?: number;
  points: { x: number; y: number }[];
  current: { x: number; y: number };
  xLabel: string;
  yLabel: string;
}

function Plot({ points, current, xLabel, yLabel, height = PLOT.height }: PlotProps) {
  if (points.length < 2) return null;
  const { width, pad } = PLOT;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [xMin, xMax] = [Math.min(...xs), Math.max(...xs)];
  const [yMin, yMax] = [Math.min(0, ...ys), Math.max(...ys)];
  const sx = (x: number) => pad + ((x - xMin) / (xMax - xMin || 1)) * (width - pad * 2);
  const sy = (y: number) => height - pad - ((y - yMin) / (yMax - yMin || 1)) * (height - pad * 2);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  const showCurrent = Number.isFinite(current.y);
  return (
    <svg width={width} height={height} role="img" aria-label={`${yLabel} / ${xLabel}`} style={{ maxWidth: "100%" }}>
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke={tokens.color.line} />
      <line x1={pad} y1={pad} x2={pad} y2={height - pad} stroke={tokens.color.line} />
      <path d={path} fill="none" stroke={tokens.color.series[0]} strokeWidth={2} />
      {showCurrent ? <circle cx={sx(current.x)} cy={sy(current.y)} r={5} fill={tokens.color.highlight} /> : null}
      <text x={width - pad} y={height - 8} textAnchor="end" fontSize={tokens.font.size.small} fill={tokens.color.muted}>
        {xLabel}
      </text>
      <text x={4} y={pad - 10} fontSize={tokens.font.size.small} fill={tokens.color.muted}>
        {yLabel}
      </text>
      <text x={pad - 4} y={height - pad + 12} textAnchor="end" fontSize={MIN_NOTE} fill={tokens.color.muted}>
        {formatNumber(xMin)}
      </text>
      <text x={width - pad} y={height - pad + 12} textAnchor="end" fontSize={MIN_NOTE} fill={tokens.color.muted}>
        {formatNumber(xMax)}
      </text>
      <text x={pad - 4} y={pad + 4} textAnchor="end" fontSize={MIN_NOTE} fill={tokens.color.muted}>
        {formatNumber(yMax)}
      </text>
    </svg>
  );
}
