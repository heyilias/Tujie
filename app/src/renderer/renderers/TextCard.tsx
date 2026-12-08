import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** The safe fallback: key points as a list, each hoverable to its source. */
export function TextCard({ spec, body, highlightedId, onHover }: RendererProps<"text_card">) {
  const byId = new Map(spec.elements.map((element) => [element.id, element]));
  return (
    <ul style={{ margin: 0, paddingLeft: 18, fontSize: tokens.font.size.body }}>
      {body.points.map((id) => {
        const element = byId.get(id);
        if (!element) return null;
        return (
          <li
            key={id}
            data-element-id={id}
            onMouseEnter={() => onHover(id)}
            onMouseLeave={() => onHover(null)}
            style={{
              background: highlightedId === id ? tokens.color.highlightFill : "transparent",
              borderLeft: element.kind === "added" ? `2px dashed ${tokens.color.added}` : "none",
              padding: "2px 4px",
            }}
          >
            {element.label}
            {element.term_en ? <span style={{ color: tokens.color.muted }}> ({element.term_en})</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
