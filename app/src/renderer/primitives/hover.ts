import type { Element, Spec } from "@shared/contracts";
import { tokens } from "../theme/tokens";

/** Mouse handlers that report which element is under the pointer (null when it leaves). */
export function hoverProps(elementId: string, onHover: (elementId: string | null) => void) {
  return {
    "data-element-id": elementId,
    onMouseEnter: () => onHover(elementId),
    onMouseLeave: () => onHover(null),
  };
}

export function elementsById(spec: Spec): Map<string, Element> {
  return new Map(spec.elements.map((element) => [element.id, element]));
}

/** Inline style for an HTML element that stands for a spec element. Added elements get a dashed edge. */
export function elementStyle(element: Element | undefined, highlighted: boolean): React.CSSProperties {
  return {
    background: highlighted ? tokens.color.highlightFill : "transparent",
    outline: highlighted ? `2px solid ${tokens.color.highlight}` : "none",
    borderLeft: element?.kind === "added" ? `2px dashed ${tokens.color.added}` : undefined,
    borderRadius: 4,
    transition: "background 120ms",
  };
}
