import { useEffect, useState } from "react";
import { t } from "../i18n";
import { elementStyle, elementsById, hoverProps } from "../primitives/hover";
import { StateTable } from "../primitives/StateTable";
import { StepControls } from "../primitives/StepControls";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** Walks through an algorithm one step at a time, showing the variables after each step. */
export function Stepper({ spec, body, highlightedId, onHover, focusId }: RendererProps<"stepper">) {
  const byId = elementsById(spec);
  const [index, setIndex] = useState(0);
  // Follow the narration: when it reaches a step's element, show that step.
  useEffect(() => {
    const at = body.steps.findIndex((s) => s.element_id === focusId);
    if (at >= 0) setIndex(at);
  }, [body.steps, focusId]);
  const step = body.steps[Math.min(index, body.steps.length - 1)]!;
  const element = byId.get(step.element_id);

  return (
    <div style={{ fontSize: tokens.font.size.body }}>
      <ol style={{ display: "flex", gap: 4, listStyle: "none", padding: 0, margin: 0, flexWrap: "wrap" }}>
        {body.steps.map((s, i) => (
          <li key={`${s.element_id}-${i}`}>
            <button
              type="button"
              onClick={() => setIndex(i)}
              aria-current={i === index}
              style={{
                width: 26,
                height: 26,
                borderRadius: 13,
                border: `1px solid ${tokens.color.accent}`,
                background: i === index ? tokens.color.accent : i < index ? tokens.color.node : tokens.color.surface,
                color: i === index ? tokens.color.accentInk : tokens.color.ink,
                cursor: "pointer",
              }}
            >
              {i + 1}
            </button>
          </li>
        ))}
      </ol>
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
      <p
        {...hoverProps(step.element_id, onHover)}
        style={{ ...elementStyle(element, highlightedId === step.element_id), padding: "4px 6px", margin: "4px 0 8px" }}
      >
        {element?.label}
        {element?.term_en ? <span style={{ color: tokens.color.muted }}> ({element.term_en})</span> : null}
      </p>
      <StateTable state={{ ...body.initial_state, ...step.state }} highlight={step.highlight ?? []} />
    </div>
  );
}
