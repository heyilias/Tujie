import type { ComponentType } from "react";
import type {
  CodeTraceBody,
  ComparisonBody,
  ConceptMapBody,
  FigureBody,
  FlowBody,
  FormulaBody,
  Source,
  Spec,
  StepperBody,
  TableBody,
  TextCardBody,
  TimelineBody,
  VisualTypeName,
} from "@shared/contracts";

/**
 * Body type for each visual type.
 * Adding a visual type: add its schema in contracts/visuals, run codegen, then add it here.
 */
export interface BodyByType {
  flow: FlowBody;
  formula: FormulaBody;
  stepper: StepperBody;
  concept_map: ConceptMapBody;
  timeline: TimelineBody;
  comparison: ComparisonBody;
  table: TableBody;
  code_trace: CodeTraceBody;
  text_card: TextCardBody;
  figure: FigureBody;
}

// Compile-time check: BodyByType has exactly one key per VisualTypeName in the contract.
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const bodyKeysMatchContract: Exact<keyof BodyByType, VisualTypeName> = true;

export interface RendererProps<K extends VisualTypeName> {
  spec: Spec;
  body: BodyByType[K];
  /** What the spec was drawn from. Table and code renderers read their cells and lines here. */
  source: Source | null;
  highlightedId: string | null;
  onHover: (elementId: string | null) => void;
  /** The element being narrated: step-by-step views (stepper, code trace) move to its step. */
  focusId?: string | null;
}

export type Renderer<K extends VisualTypeName> = ComponentType<RendererProps<K>>;
