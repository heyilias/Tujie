// Component registry: the panel picks a renderer by visual type through this map only.
// The mapped type makes a missing visual type a COMPILE error, not a blank panel.
import type { VisualTypeName } from "@shared/contracts";
import { CodeTrace } from "./CodeTrace";
import { Comparison } from "./Comparison";
import { ConceptMap } from "./ConceptMap";
import { Figure } from "./Figure";
import { Flow } from "./Flow";
import { Formula } from "./Formula";
import { Stepper } from "./Stepper";
import { Table } from "./Table";
import { TextCard } from "./TextCard";
import { Timeline } from "./Timeline";
import type { Renderer } from "./types";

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
  figure: Figure,
};
