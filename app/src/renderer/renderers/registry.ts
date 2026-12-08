// Component registry: the panel picks a renderer by visual type through this map only.
// The mapped type makes a missing visual type a COMPILE error, not a blank panel.
import { createElement } from "react";
import type { TextCardBody, VisualTypeName } from "@shared/contracts";
import { CodeTrace } from "./CodeTrace";
import { Comparison } from "./Comparison";
import { ConceptMap } from "./ConceptMap";
import { Flow } from "./Flow";
import { Formula } from "./Formula";
import { Stepper } from "./Stepper";
import { Table } from "./Table";
import { TextCard } from "./TextCard";
import { Timeline } from "./Timeline";
import type { Renderer } from "./types";

/** Placeholder until the glass board draws figures: the callouts, then the takeaway, as points.
 * Their boxes on the real figure already come with the grounding (BoxAnchor → `boxes`). */
const FigureAsPoints: Renderer<"figure"> = (props) => {
  const { body, ...rest } = props;
  const points = [...body.callouts.map((callout) => callout.element_id)];
  if (body.takeaway) points.push(body.takeaway);
  return createElement(TextCard, { ...rest, body: { points: points as TextCardBody["points"] } });
};

export const renderers: { [K in VisualTypeName]: Renderer<K> } = {
  flow: Flow,
  formula: Formula,
  stepper: Stepper,
  concept_map: ConceptMap,
  timeline: Timeline,
  comparison: Comparison,
  table: Table,
  code_trace: CodeTrace,
  text_card: TextCard,
  figure: FigureAsPoints,
};
