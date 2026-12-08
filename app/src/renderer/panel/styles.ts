import { tokens } from "../theme/tokens";

export function buttonStyle(kind: "primary" | "plain" | "icon" = "plain", active = false): React.CSSProperties {
  const base: React.CSSProperties = {
    fontFamily: "inherit",
    fontSize: tokens.font.size.body,
    borderRadius: tokens.radius,
    cursor: "pointer",
    padding: "6px 12px",
    border: `1px solid ${tokens.color.line}`,
    background: tokens.color.surface,
    color: tokens.color.ink,
  };
  if (kind === "primary") return { ...base, background: tokens.color.accent, borderColor: tokens.color.accent, color: tokens.color.accentInk };
  if (kind === "icon")
    return {
      ...base,
      padding: "2px 8px",
      border: "none",
      background: active ? tokens.color.node : "transparent",
      color: active ? tokens.color.accent : tokens.color.muted,
    };
  return { ...base, background: active ? tokens.color.node : base.background, borderColor: active ? tokens.color.accent : tokens.color.line };
}
