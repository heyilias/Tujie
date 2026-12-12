// The Settings window's small kit: cards, fields, toggles, segmented choices and buttons, in the
// pill's and the panel's look (navy #0B0F1A, the neon rim as the accent: panel/chrome.ts).
import type { CSSProperties, ReactNode } from "react";
import { chrome } from "../panel/chrome";

export const ui = {
  bg: "#0B0F1A",
  panel: "#111726",
  raised: "#161D2E",
  line: "rgba(255, 255, 255, 0.08)",
  lineStrong: "rgba(255, 255, 255, 0.16)",
  ink: "#EEF1F6",
  muted: "rgba(206, 212, 224, 0.68)",
  faint: "rgba(206, 212, 224, 0.42)",
  cyan: "#16C8F5",
  rim: chrome.rim,
  ok: "#4ADE9B",
  error: "#FF7A93",
  font: chrome.font,
};

const css = document.createElement("style");
css.textContent = `
  * { box-sizing: border-box; }
  body { font-family: ${ui.font}; color: ${ui.ink}; -webkit-font-smoothing: antialiased; }
  ::selection { background: rgba(52, 120, 246, 0.45); }
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.10); border-radius: 5px; border: 2px solid transparent; background-clip: padding-box; }
  ::-webkit-scrollbar-thumb:hover { background-color: rgba(255,255,255,0.18); }
  .h-btn { transition: background 120ms ease, border-color 120ms ease, filter 120ms ease, transform 100ms ease; }
  .h-btn:hover:not(:disabled) { background: rgba(255,255,255,0.08); }
  .h-btn.primary:hover:not(:disabled) { filter: brightness(1.1); background: ${ui.rim}; }
  .h-btn:active:not(:disabled) { transform: scale(0.98); }
  .h-input { transition: border-color 120ms ease, background 120ms ease; }
  .h-input:focus { border-color: rgba(22, 200, 245, 0.7) !important; background: #0E1422 !important; outline: none; }
  .h-nav { transition: background 120ms ease, color 120ms ease; }
  .h-nav:hover { background: rgba(255,255,255,0.05); color: ${ui.ink}; }
  .h-row { transition: background 120ms ease; }
  .h-row:hover { background: rgba(255,255,255,0.04); }
  @keyframes h-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .h-fade { animation: h-in 180ms ease-out both; }
`;
document.head.append(css);

export function Card(props: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section
      className="h-fade"
      style={{
        background: ui.panel,
        border: `1px solid ${ui.line}`,
        borderRadius: 16,
        padding: "20px 22px",
        marginBottom: 16,
      }}
    >
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{props.title}</h2>
      {props.hint ? <p style={{ margin: "4px 0 0", fontSize: 13, color: ui.muted }}>{props.hint}</p> : null}
      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 14 }}>{props.children}</div>
    </section>
  );
}

export function Field(props: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 12.5, color: ui.muted, fontWeight: 500 }}>{props.label}</span>
      {props.children}
      {props.hint ? <span style={{ fontSize: 12, color: ui.faint }}>{props.hint}</span> : null}
    </label>
  );
}

export const inputStyle: CSSProperties = {
  height: 38,
  padding: "0 12px",
  borderRadius: 10,
  border: `1px solid ${ui.lineStrong}`,
  background: ui.raised,
  color: ui.ink,
  font: `400 14px ${ui.font}`,
  width: "100%",
};

export function Input(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "password";
  mono?: boolean;
}) {
  return (
    <input
      className="h-input"
      type={props.type ?? "text"}
      value={props.value}
      placeholder={props.placeholder}
      spellCheck={false}
      onChange={(event) => props.onChange(event.target.value)}
      style={{ ...inputStyle, fontFamily: props.mono ? "Consolas, monospace" : ui.font }}
    />
  );
}

export function Select(props: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <select
      className="h-input"
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
      style={{ ...inputStyle, appearance: "auto", cursor: "pointer" }}
    >
      {props.options.map((o) => (
        <option key={o.value} value={o.value} style={{ background: ui.raised }}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      style={{
        display: "inline-flex",
        padding: 3,
        gap: 3,
        borderRadius: 12,
        background: ui.bg,
        border: `1px solid ${ui.line}`,
        alignSelf: "flex-start",
      }}
    >
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            className="h-btn"
            onClick={() => props.onChange(o.value)}
            style={{
              height: 32,
              padding: "0 14px",
              borderRadius: 9,
              border: "none",
              cursor: "pointer",
              font: `500 13px ${ui.font}`,
              color: on ? "#fff" : ui.muted,
              background: on ? "linear-gradient(180deg, #24304A, #1B2438)" : "transparent",
              boxShadow: on ? "inset 0 0 0 1px rgba(22,200,245,0.35)" : "none",
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle(props: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      onClick={() => props.onChange(!props.on)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        background: "transparent",
        border: "none",
        padding: 0,
        color: ui.ink,
        cursor: "pointer",
        textAlign: "left",
        font: `400 14px ${ui.font}`,
      }}
    >
      <span style={{ flex: 1 }}>
        {props.label}
        {props.hint ? (
          <span style={{ display: "block", fontSize: 12.5, color: ui.faint, marginTop: 2 }}>{props.hint}</span>
        ) : null}
      </span>
      <span
        style={{
          width: 40,
          height: 22,
          borderRadius: 11,
          padding: 2,
          background: props.on ? ui.rim : "rgba(255,255,255,0.14)",
          transition: "background 160ms ease",
          flex: "0 0 40px",
        }}
      >
        <span
          style={{
            display: "block",
            width: 18,
            height: 18,
            borderRadius: 9,
            background: "#fff",
            transform: props.on ? "translateX(18px)" : "none",
            transition: "transform 160ms ease",
          }}
        />
      </span>
    </button>
  );
}

export function Button(props: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={props.primary ? "h-btn primary" : "h-btn"}
      disabled={props.disabled}
      onClick={props.onClick}
      style={{
        height: 36,
        padding: "0 16px",
        borderRadius: 10,
        border: props.primary ? "none" : `1px solid ${ui.lineStrong}`,
        background: props.primary ? ui.rim : "transparent",
        color: props.danger ? ui.error : "#fff",
        font: `500 13.5px ${ui.font}`,
        cursor: props.disabled ? "default" : "pointer",
        opacity: props.disabled ? 0.45 : 1,
        whiteSpace: "nowrap",
      }}
    >
      {props.children}
    </button>
  );
}
