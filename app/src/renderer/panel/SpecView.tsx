import { Component, type ReactNode } from "react";
import type { GroundingResult, Source, Spec, VisualTypeName } from "@shared/contracts";
import type { Box } from "@shared/ipc/channels";
import { renderers } from "../renderers/registry";
import type { BodyByType, Renderer } from "../renderers/types";
import { TextCard } from "../renderers/TextCard";
import type { Reveal } from "../state/conductor";
import { REVEAL_SCOPE, revealCss } from "./reveal";

interface SpecViewProps {
  spec: Spec;
  source: Source | null;
  highlightedId: string | null;
  onHover: (elementId: string | null) => void;
  /** The narration's reveal: parts not reached yet held back, the current one marked. */
  reveal?: Reveal | null;
  /** Where the elements are on screen, and the selection's picture (a figure tour uses both). */
  grounding?: GroundingResult[];
  picture?: { url: string; box: Box } | null;
}

/** The renderer for `spec.type`, guarded: the panel and the board both draw through this. */
export function SpecRenderer(
  props: Omit<SpecViewProps, "reveal"> & { focusId?: string | null; room?: { width: number; height: number } | null },
) {
  const type: VisualTypeName = props.spec.type;
  const Component = renderers[type] as Renderer<typeof type>;
  return (
    <RenderGuard key={`${props.spec.type}:${props.spec.title}`} fallback={<ElementList {...props} />}>
      <Component {...props} body={props.spec.body as BodyByType[typeof type]} />
    </RenderGuard>
  );
}

/** Picks the renderer for `spec.type` from the registry. The agent has already validated the body. */
export function SpecView({ reveal, ...props }: SpecViewProps) {
  return (
    <div className={REVEAL_SCOPE}>
      <style>{revealCss(reveal ?? null)}</style>
      <SpecRenderer {...props} focusId={reveal?.current ?? null} />
    </div>
  );
}

/** If a renderer throws on an unexpected body, show the elements as a plain list instead of a blank panel. */
class RenderGuard extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error("[renderer]", error);
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function ElementList({ spec, source, highlightedId, onHover }: Omit<SpecViewProps, "reveal">) {
  const points = spec.elements.map((element) => element.id).slice(0, 5) as BodyByType["text_card"]["points"];
  return <TextCard spec={spec} source={source} body={{ points }} highlightedId={highlightedId} onHover={onHover} />;
}
