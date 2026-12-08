import { elementStyle, elementsById, hoverProps } from "../primitives/hover";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** Events in order, on a vertical line (fits the narrow panel). */
export function Timeline({ spec, body, highlightedId, onHover }: RendererProps<"timeline">) {
  const byId = elementsById(spec);
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, position: "relative", fontSize: tokens.font.size.body }}>
      <div
        aria-hidden
        style={{ position: "absolute", left: 88, top: 6, bottom: 6, width: 2, background: tokens.color.line }}
      />
      {body.events.map((event) => {
        const element = byId.get(event.element_id);
        return (
          <li
            key={event.element_id}
            {...hoverProps(event.element_id, onHover)}
            style={{ display: "grid", gridTemplateColumns: "80px 18px 1fr", alignItems: "start", gap: 4, padding: "6px 0" }}
          >
            <span style={{ textAlign: "right", fontWeight: 600, color: tokens.color.accent }}>{event.date_text}</span>
            <span
              aria-hidden
              style={{
                width: 12,
                height: 12,
                marginTop: 3,
                marginLeft: 3,
                borderRadius: 6,
                background: highlightedId === event.element_id ? tokens.color.highlight : tokens.color.accent,
                position: "relative",
              }}
            />
            <span style={{ ...elementStyle(element, highlightedId === event.element_id), padding: "0 4px" }}>
              {element?.label}
              {element?.term_en ? <span style={{ color: tokens.color.muted }}> ({element.term_en})</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
