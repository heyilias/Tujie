import { useEffect, useState } from "react";
import { t } from "../i18n";
import { elementStyle, elementsById, hoverProps } from "../primitives/hover";
import { StateTable } from "../primitives/StateTable";
import { StepControls } from "../primitives/StepControls";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** The captured code, stepped through line range by line range. The code is never run. */
export function CodeTrace({ spec, body, source, highlightedId, onHover, focusId }: RendererProps<"code_trace">) {
  const byId = elementsById(spec);
  const [index, setIndex] = useState(0);
  // Follow the narration: when it reaches a step's element, show that step.
  useEffect(() => {
    const at = body.steps.findIndex((s) => s.element_id === focusId);
    if (at >= 0) setIndex(at);
  }, [body.steps, focusId]);
  const region = source?.regions.find((r) => r.id === body.region);
  const lines = region?.lines ?? null;
  if (!lines || lines.length === 0) return <p style={{ color: tokens.color.muted }}>{t(spec.language, "missingRegion")}</p>;

  const step = body.steps[Math.min(index, body.steps.length - 1)]!;
  const element = byId.get(step.element_id);
  const hovered = body.steps.find((s) => s.element_id === highlightedId);
  const isActive = (line: number) => line >= step.from_line && line <= step.to_line;
  const isHovered = (line: number) => hovered !== undefined && line >= hovered.from_line && line <= hovered.to_line;

  return (
    <div style={{ fontSize: tokens.font.size.body }}>
      <pre
        style={{
          margin: 0,
          padding: `${tokens.space.s}px 0`,
          background: tokens.color.subtle,
          borderRadius: tokens.radius,
          fontFamily: tokens.font.mono,
          fontSize: 12,
          overflowX: "auto",
        }}
      >
        {lines.map((line, i) => {
          const number = i + 1;
          return (
            <div
              key={number}
              style={{
                display: "flex",
                background: isActive(number) ? tokens.color.speaking : isHovered(number) ? tokens.color.highlightFill : "transparent",
                borderLeft: `3px solid ${isActive(number) ? tokens.color.highlight : "transparent"}`,
              }}
            >
              <span style={{ flex: "none", width: 32, textAlign: "right", paddingRight: 8, color: tokens.color.muted, userSelect: "none" }}>{number}</span>
              {/* A long line wraps (keeping its indentation) instead of running past the card. */}
              <span style={{ flex: 1, minWidth: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{line}</span>
            </div>
          );
        })}
      </pre>
      <StepControls
        index={index}
        count={body.steps.length}
        onChange={setIndex}
        labels={{
          prev: t(spec.language, "prev"),
          next: t(spec.language, "next"),
          counter: t(spec.language, "stepCounter", { i: index + 1, n: body.steps.length }),
        }}
      />
      <p {...hoverProps(step.element_id, onHover)} style={{ ...elementStyle(element, highlightedId === step.element_id), padding: "4px 6px", margin: "4px 0" }}>
        {element?.label}
      </p>
      {step.state && Object.keys(step.state).length > 0 ? (
        <>
          <StateTable state={step.state} />
          <p style={{ fontSize: tokens.font.size.small, color: tokens.color.muted, margin: "4px 0 0" }}>
            {t(spec.language, "exampleValues")}
          </p>
        </>
      ) : null}
    </div>
  );
}
