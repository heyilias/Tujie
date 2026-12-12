import { chrome } from "./chrome";

export type ButtonKind = "primary" | "plain" | "icon";

/** The panel's buttons on the navy: primary on the mark's gradient, plain as a glass chip, icon bare. */
export function buttonStyle(kind: ButtonKind = "plain", active = false): React.CSSProperties {
  const base: React.CSSProperties = {
    fontFamily: "inherit",
    fontSize: 13,
    lineHeight: "18px",
    borderRadius: chrome.radius,
    cursor: "pointer",
    padding: "7px 14px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    whiteSpace: "nowrap",
    border: `1px solid ${chrome.line}`,
    background: chrome.wash,
    color: chrome.ink,
  };
  if (kind === "primary")
    return { ...base, border: "1px solid transparent", background: chrome.grad, color: "#ffffff", fontWeight: 600, boxShadow: chrome.glow };
  if (kind === "icon")
    return {
      ...base,
      padding: "5px 9px",
      border: "1px solid transparent",
      background: active ? chrome.accentSoft : "transparent",
      color: active ? chrome.ink : chrome.muted,
    };
  return {
    ...base,
    background: active ? chrome.accentSoft : base.background,
    borderColor: active ? chrome.accentSoftBorder : chrome.line,
  };
}

/** The class that gives a button of `kind` its hover state (PANEL_CSS). */
export function buttonClass(kind: ButtonKind = "plain"): string {
  return kind === "primary" ? "tjp-primary" : kind === "icon" ? "tjp-icon" : "tjp-plain";
}
