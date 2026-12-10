// The one place the app imports contract types from. Everything here is generated from
// ../contracts by `npm run codegen`; to change a type, change the JSON schema, not this file.

export type { Spec, Element, QuoteAnchor, CellAnchor, LinesAnchor, BoxAnchor, GlossaryEntry } from "@generated/spec";
export type { VisualTypeName, Language } from "@generated/common";
export type { Source, Region, Cell, RegionKind } from "@generated/source";
export type {
  StreamEvent,
  RoutedEvent,
  SpecPartialEvent,
  SpecFinalEvent,
  AudioEvent,
  HookEvent,
  TraceEvent,
  DoneEvent,
  ErrorEvent,
  GroundingResult,
  GroundedWord,
  ScriptEvent,
  ScriptSegment,
  WordMark,
  Motion,
  Lesson,
} from "@generated/events";
export type {
  ExplainRequest,
  ExplainAccepted,
  HealthResponse,
  FollowupRequest,
  VoiceRequest,
  VoiceResult,
  GlossaryResponse,
} from "@generated/api";
export type { FlowBody, FlowEdge } from "@generated/visuals/flow";
export type { TextCardBody } from "@generated/visuals/text_card";
export type { FigureBody, FigureCallout } from "@generated/visuals/figure";
export type { FormulaBody, FormulaVariable, FormulaPlot } from "@generated/visuals/formula";
export type { StepperBody, StepperStep } from "@generated/visuals/stepper";
export type { ConceptMapBody, ConceptEdge } from "@generated/visuals/concept_map";
export type { TimelineBody, TimelineEvent } from "@generated/visuals/timeline";
export type { ComparisonBody, ComparisonDimension } from "@generated/visuals/comparison";
export type { TableBody, TableFocus } from "@generated/visuals/table";
export type { CodeTraceBody, CodeStep } from "@generated/visuals/code_trace";
