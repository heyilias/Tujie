// The panel's look, after the TuJie design (the toolbar pill and the logo): deep navy, soft white
// text, and the mark's gradient (blue → violet → magenta) on the rim, the active tab and the
// main button. The drawing itself sits on a white sheet, so the renderers keep their colours
// (theme/tokens, shared with the board's re-inking) untouched.

/** The mark's three colours (board/Logo.tsx LOGO_GRADIENT). */
const BLUE = "#3B9EFF";
const VIOLET = "#7C5CFF";
const MAGENTA = "#E040C8";

export const chrome = {
  /** The window: deep navy. */
  bg: "#0B0F1A",
  /** Raised strips (header, composer) and fields. */
  raised: "#111726",
  field: "#0E1320",
  /** Faint fills and hairlines. */
  wash: "rgba(255, 255, 255, 0.05)",
  hover: "rgba(255, 255, 255, 0.09)",
  line: "rgba(255, 255, 255, 0.10)",
  lineStrong: "rgba(255, 255, 255, 0.18)",
  ink: "#F3F3F3",
  /** Secondary text, still above 4.5:1 on the navy. */
  muted: "rgba(206, 208, 214, 0.78)",
  accent: "#8EC3FF",
  added: "#E58CF2",
  live: "#E34BCB",
  error: "#e8a9b1",
  /** The selected tab, the progress chips. */
  accentSoft: "rgba(124, 92, 255, 0.20)",
  accentSoftBorder: "rgba(141, 168, 206, 0.45)",
  accentSoftInk: "#dfe6ff",
  /** The mark's gradient, left to right. */
  grad: `linear-gradient(90deg, ${BLUE}, ${VIOLET}, ${MAGENTA})`,
  /** The rim: the toolbar's band of colour (cyan, electric blue, purple, violet, magenta). */
  rim: "linear-gradient(100deg, #16C8F5 0%, #3478F6 25%, #7048EF 50%, #A43CE0 75%, #E34BCB 100%)",
  glow: "0 6px 18px -6px rgba(124, 92, 255, 0.75)",
  font: '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif',
  radius: 10,
} as const;

/** The panel's sheet: hover states, focus rings, placeholder, scrollbars, keyframes. */
export const PANEL_CSS = `
html, body { background: ${chrome.bg}; }
.tjp { -webkit-font-smoothing: antialiased; }
.tjp ::selection { background: rgba(124, 92, 255, 0.45); color: #fff; }
.tjp button { transition: background 120ms ease, color 120ms ease, border-color 120ms ease, filter 120ms ease; }
.tjp button:disabled { cursor: default; opacity: 0.45; }
.tjp .tjp-icon:not(:disabled):hover { background: ${chrome.hover} !important; color: ${chrome.ink} !important; }
.tjp .tjp-plain:not(:disabled):hover { background: ${chrome.hover} !important; border-color: ${chrome.lineStrong} !important; }
.tjp .tjp-primary:not(:disabled):hover { filter: brightness(1.1); }
.tjp .tjp-tab:not([aria-selected="true"]):hover { color: ${chrome.ink} !important; background: ${chrome.wash} !important; }
.tjp button:focus-visible, .tjp input:focus-visible, .tjp summary:focus-visible { outline: 2px solid ${chrome.accent}; outline-offset: 2px; }
.tjp input::placeholder { color: ${chrome.muted}; }
.tjp-field:focus-within { box-shadow: 0 0 0 3px rgba(124, 92, 255, 0.22); }
.tjp ::-webkit-scrollbar { width: 10px; height: 10px; }
.tjp ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.14); border-radius: 6px; border: 2px solid ${chrome.bg}; }
.tjp ::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.24); }
.tjp ::-webkit-scrollbar-track, .tjp ::-webkit-scrollbar-corner { background: transparent; }
@keyframes tjp-shimmer { 0%, 100% { opacity: 0.35; } 50% { opacity: 0.8; } }
@keyframes tjp-breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
@media (prefers-reduced-motion: reduce) { .tjp * { animation: none !important; } }
`;
