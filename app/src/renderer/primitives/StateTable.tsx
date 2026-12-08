import { tokens } from "../theme/tokens";

export interface StateTableProps {
  state: Record<string, string | number | boolean>;
  highlight?: readonly string[];
}

/** Variable name → value, with changed variables highlighted. */
export function StateTable({ state, highlight = [] }: StateTableProps) {
  const entries = Object.entries(state);
  if (entries.length === 0) return null;
  return (
    <table style={{ borderCollapse: "collapse", fontFamily: tokens.font.mono, fontSize: tokens.font.size.body }}>
      <tbody>
        {entries.map(([name, value]) => {
          const hot = highlight.includes(name);
          return (
            <tr key={name} style={{ background: hot ? tokens.color.highlightFill : "transparent" }}>
              <td style={{ padding: "2px 10px 2px 4px", color: tokens.color.muted }}>{name}</td>
              <td style={{ padding: "2px 4px", fontWeight: hot ? 600 : 400 }}>{String(value)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
