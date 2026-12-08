import { elementStyle, elementsById, hoverProps } from "../primitives/hover";
import { tokens } from "../theme/tokens";
import type { RendererProps } from "./types";

/** Two things side by side, one row per dimension. */
export function Comparison({ spec, body, highlightedId, onHover }: RendererProps<"comparison">) {
  const byId = elementsById(spec);
  const cell: React.CSSProperties = { padding: "6px 8px", borderBottom: `1px solid ${tokens.color.line}`, verticalAlign: "top" };
  return (
    <table style={{ borderCollapse: "collapse", width: "100%", fontSize: tokens.font.size.body }}>
      <thead>
        <tr>
          <th style={cell} />
          {body.items.map((id, i) => {
            const element = byId.get(id);
            return (
              <th
                key={id}
                {...hoverProps(id, onHover)}
                style={{
                  ...cell,
                  ...elementStyle(element, highlightedId === id),
                  color: tokens.color.series[i],
                  textAlign: "left",
                  borderBottom: `3px solid ${tokens.color.series[i]}`,
                }}
              >
                {element?.label}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {body.dimensions.map((dimension) => {
          const element = byId.get(dimension.name_id);
          return (
            <tr key={dimension.name_id} {...hoverProps(dimension.name_id, onHover)}>
              <th
                scope="row"
                style={{ ...cell, ...elementStyle(element, highlightedId === dimension.name_id), textAlign: "left", fontWeight: 600 }}
              >
                {element?.label}
              </th>
              {dimension.values.map((value, i) => {
                // Values are element ids (contracts/visuals/comparison.json); older specs held plain text.
                const valueElement = byId.get(value);
                return valueElement ? (
                  <td key={i} {...hoverProps(value, onHover)} style={{ ...cell, ...elementStyle(valueElement, highlightedId === value) }}>
                    {valueElement.label}
                  </td>
                ) : (
                  <td key={i} style={cell}>
                    {value}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
