import { t } from "../i18n";
import { elementStyle, elementsById, hoverProps } from "../primitives/hover";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** The captured table itself (read locally, not by a model), with the cells that matter highlighted. */

/** Cells up to this many characters never wrap. */
const SHORT_CELL = 18;
/** A long cell wraps at about this width (px). */
const LONG_CELL_MAX = 220;
export function Table({ spec, body, source, highlightedId, onHover }: RendererProps<"table">) {
  const byId = elementsById(spec);
  const region = source?.regions.find((r) => r.id === body.region);
  const rows = region?.cells ?? null;
  if (!rows || rows.length === 0) return <p style={{ color: tokens.color.muted }}>{t(spec.language, "missingRegion")}</p>;

  const headerRows = body.header_rows ?? 1;
  const focusOf = new Map<string, string>(); // "r,c" -> element id
  for (const focus of body.focus) for (const [r, c] of focus.cells) focusOf.set(`${r},${c}`, focus.element_id);

  return (
    <div style={{ fontSize: tokens.font.size.body }}>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse" }}>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((value, c) => {
                  const elementId = focusOf.get(`${r},${c}`);
                  const hot = elementId !== undefined && highlightedId === elementId;
                  const Tag = r < headerRows ? "th" : "td";
                  return (
                    <Tag
                      key={c}
                      {...(elementId ? hoverProps(elementId, onHover) : {})}
                      style={{
                        padding: "4px 10px",
                        border: `1px solid ${tokens.color.line}`,
                        background: hot ? tokens.color.highlightFill : elementId ? tokens.color.node : r < headerRows ? tokens.color.subtle : "transparent",
                        outline: hot ? `2px solid ${tokens.color.highlight}` : "none",
                        textAlign: "left",
                        // Short cells (numbers, O(n²·d)) stay on one line; long ones wrap, so a wide
                        // table fits the card instead of running past its edge.
                        whiteSpace: value.text.length <= SHORT_CELL ? "nowrap" : "normal",
                        overflowWrap: "break-word",
                        maxWidth: LONG_CELL_MAX,
                      }}
                    >
                      {value.text}
                    </Tag>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {body.focus.length > 0 || (body.insights?.length ?? 0) > 0 ? (
        <>
          <h3 style={{ fontSize: tokens.font.size.body, margin: `${tokens.space.m}px 0 4px` }}>{t(spec.language, "insights")}</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {[...body.focus.map((f) => f.element_id), ...(body.insights ?? [])].map((id) => {
              const element = byId.get(id);
              if (!element) return null;
              return (
                <li key={id} {...hoverProps(id, onHover)} style={{ ...elementStyle(element, highlightedId === id), padding: "2px 4px" }}>
                  {element.label}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
