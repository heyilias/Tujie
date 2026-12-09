// The board's two materials and how the existing renderers are re-inked for them.
// - "glass": light frosted glass (Apple vibrancy / Fluent acrylic: blur, a luminosity tint,
//   a whisper of grain, a specular top edge, a hairline border, a soft inner shadow).
// - "lightboard": dark smoked glass with glowing marker strokes (IBM Technology's lightboard).
// The renderers stay untouched: their colours come from theme/tokens, so this scoped sheet
// matches those values (SVG presentation attributes) or overrides inline styles (HTML).
import { tokens } from "../theme/tokens";

export type BoardTheme = "glass" | "lightboard";

export const THEME_KEY = "tujie.board.theme";

/** The stored choice wins; otherwise Windows' light/dark mode picks. */
export function defaultTheme(stored: string | null, systemDark: boolean): BoardTheme {
  if (stored === "glass" || stored === "lightboard") return stored;
  return systemDark ? "lightboard" : "glass";
}

export const otherTheme = (theme: BoardTheme): BoardTheme => (theme === "glass" ? "lightboard" : "glass");

/** Handwriting faces that ship with Windows, then Kai for Chinese, then a clean sans. */
export const HAND_FONT = '"Ink Free", "Segoe Print", KaiTi, STKaiti, "Segoe UI", system-ui, sans-serif';

interface Palette {
  ink: string;
  inkSoft: string;
  pen: string;
  pen2: string;
  added: string;
  wire: string;
  nodeFill: string;
  rule: string;
  current: string;
  mark: string;
  markNow: string;
  glow: string;
  tint: string;
  backdrop: string;
  chrome: string;
  chromeInk: string;
  rim: string;
  shadow: string;
  stroke: string;
}

const PALETTES: Record<BoardTheme, Palette> = {
  glass: {
    ink: "#1b2232",
    inkSoft: "rgba(27, 34, 50, 0.6)",
    pen: "#2f5bea",
    pen2: "#e0661b",
    added: "#7a4ff0",
    wire: "#3d4a66",
    nodeFill: "rgba(255, 255, 255, 0.55)",
    rule: "rgba(27, 34, 50, 0.16)",
    current: "#f2a100",
    mark: "rgba(255, 213, 79, 0.42)",
    markNow: "rgba(255, 190, 30, 0.7)",
    glow: "rgba(255, 196, 0, 0.55)",
    tint: "linear-gradient(180deg, rgba(255, 255, 255, 0.74) 0%, rgba(246, 248, 252, 0.66) 100%)",
    backdrop: "blur(26px) saturate(1.7) brightness(1.06)",
    chrome: "rgba(255, 255, 255, 0.72)",
    chromeInk: "#1b2232",
    rim: "rgba(255, 255, 255, 0.85)",
    shadow: "rgba(16, 24, 40, 0.16)",
    stroke: "none",
  },
  lightboard: {
    ink: "#f4f7fb",
    inkSoft: "rgba(232, 238, 248, 0.66)",
    pen: "#5ce1ff",
    pen2: "#ffd24a",
    added: "#ff7ad9",
    wire: "#bde9ff",
    nodeFill: "rgba(92, 225, 255, 0.07)",
    rule: "rgba(255, 255, 255, 0.16)",
    current: "#ffd24a",
    mark: "rgba(255, 220, 90, 0.28)",
    markNow: "rgba(255, 214, 64, 0.55)",
    glow: "rgba(92, 225, 255, 0.55)",
    tint: "radial-gradient(120% 90% at 30% 0%, rgba(22, 28, 40, 0.80) 0%, rgba(8, 10, 15, 0.88) 70%)",
    backdrop: "blur(30px) saturate(1.2) brightness(0.55)",
    chrome: "rgba(22, 26, 36, 0.78)",
    chromeInk: "#f4f7fb",
    rim: "rgba(255, 255, 255, 0.22)",
    shadow: "rgba(0, 0, 0, 0.5)",
    // Marker ink glows: a tight core and a soft halo.
    stroke: "drop-shadow(0 0 1.5px currentColor) drop-shadow(0 0 7px rgba(92, 225, 255, 0.45))",
  },
};

/** One fine grain tile (Fluent acrylic's noise layer), as a data URL. */
const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0.55 0'/></filter><rect width='140' height='140' filter='url(%23n)'/></svg>\")";

const c = tokens.color;

/** "#ffb020" → "rgb(255, 176, 32)", as the browser writes an inline style colour. */
export function cssRgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** The whole board's style sheet for `theme`. Everything is scoped under `.tjb`. */
export function boardCss(theme: BoardTheme): string {
  const p = PALETTES[theme];
  const dark = theme === "lightboard";
  const S = ".tjb .tjb-draw";
  return `
.tjb { --ink:${p.ink}; --ink-soft:${p.inkSoft}; --pen:${p.pen}; --pen2:${p.pen2}; --added:${p.added};
  --wire:${p.wire}; --node-fill:${p.nodeFill}; --rule:${p.rule}; --current:${p.current}; --mark:${p.mark};
  --mark-now:${p.markNow}; --glow:${p.glow}; --chrome:${p.chrome}; --chrome-ink:${p.chromeInk}; --hand:${HAND_FONT};
  position:absolute; inset:0; color:var(--ink); font-family:${tokens.font.family}; -webkit-font-smoothing:antialiased;
  user-select:none; overflow:hidden; border-radius:14px; }
.tjb * { box-sizing:border-box; }
.tjb-pane { position:absolute; inset:0; border-radius:14px; overflow:hidden; isolation:isolate;
  box-shadow: inset 0 0 0 1px ${p.rim}, inset 0 1px 0 0 ${p.rim}, inset 0 -18px 40px -24px ${p.shadow}, inset 0 18px 30px -28px ${p.shadow}; }
.tjb-under { position:absolute; inset:0; z-index:0; background:var(--paper, #fff); }
.tjb-blur { position:absolute; inset:-48px; filter:${p.backdrop}; transform:translateZ(0); }
.tjb-blur > * { position:absolute; }
.tjb-blur img { display:block; }
.tjb-pagetext { color:#2b2f36; font:18px/1.6 Georgia, "Times New Roman", serif; padding:56px 72px; white-space:pre-wrap; }
.tjb-tint { position:absolute; inset:0; background:${p.tint}; }
.tjb-grain { position:absolute; inset:0; background-image:${GRAIN}; opacity:${dark ? 0.06 : 0.05}; mix-blend-mode:${dark ? "screen" : "multiply"}; }
.tjb-rim { position:absolute; inset:0; z-index:9; pointer-events:none; border-radius:14px;
  border:1px solid ${dark ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.14)"};
  background: linear-gradient(180deg, ${dark ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.65)"} 0, transparent 1.5px),
    linear-gradient(135deg, ${dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.35)"} 0%, transparent 38%); }

/* Source words glowing through the glass: the sharp screenshot, cut to each line. */
.tjb-glow { position:absolute; inset:0; z-index:1; pointer-events:none; }
.tjb-src { position:absolute; border-radius:5px; background-repeat:no-repeat; opacity:0;
  transition: opacity 320ms ease, box-shadow 320ms ease; }
.tjb-src.on { opacity:1; box-shadow: 0 0 0 1.5px var(--glow), 0 0 22px 2px var(--glow); }
.tjb-src.hover { opacity:1; box-shadow: 0 0 0 2px var(--pen), 0 0 18px 0 var(--glow); }
.tjb-src::after { content:""; position:absolute; inset:0; border-radius:inherit; background:var(--mark); mix-blend-mode:multiply; }
/* A whole region (a figure, a paragraph without line boxes): lit by its edge, not flooded. */
.tjb-src.big::after { background:transparent; }
.tjb-src.big.on, .tjb-src.big.hover { opacity:${dark ? 0.5 : 0.85}; box-shadow: 0 0 0 1.5px var(--glow), 0 0 26px 0 var(--glow); }
/* A figure under a tour: the real figure, sharp, laid on the glass like a print. */
.tjb-src.fig { opacity:${dark ? 0.94 : 1}; border-radius:6px; animation: tjb-in 420ms ease both;
  box-shadow: 0 0 0 1px var(--rule), 0 12px 32px -14px ${p.shadow}; ${dark ? "filter: brightness(0.92);" : ""} }
.tjb-src.fig::after { background:transparent; }
.tjb-figure { position:absolute; inset:0; z-index:2; pointer-events:none; }
.tjb-figure g[data-element-id] { pointer-events:auto; }
.tjb-word { position:absolute; border-radius:3px; background:var(--mark-now); mix-blend-mode:${dark ? "screen" : "multiply"};
  transition: left 90ms linear, width 90ms linear; }

/* Layout */
.tjb-head { position:absolute; left:0; right:0; top:0; z-index:3; display:flex; align-items:baseline; gap:10px;
  padding:14px 18px 0 20px; pointer-events:none; }
.tjb-title { margin:0; font-family:var(--hand); font-weight:600; font-size:21px; line-height:1.2; color:var(--ink);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:calc(100% - 40px);
  ${dark ? "text-shadow:0 0 10px rgba(255,255,255,0.35);" : ""} }
.tjb-title.write { animation: tjb-write 900ms steps(28, end) both; }
.tjb-sub { font-size:12px; color:var(--ink-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tjb-badge { font-size:10.5px; letter-spacing:.04em; text-transform:uppercase; color:var(--ink-soft);
  border:1px solid var(--rule); border-radius:999px; padding:1px 7px; white-space:nowrap; }
.tjb-stage { position:absolute; left:16px; right:16px; top:52px; bottom:46px; z-index:2;
  display:flex; align-items:center; justify-content:center; }
.tjb-fit { transform-origin:center center; will-change:transform; }
.tjb-note { position:absolute; left:20px; right:20px; bottom:12px; z-index:3; min-height:24px; pointer-events:none;
  font-family:var(--hand); font-size:17px; color:var(--pen); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  ${dark ? "text-shadow:0 0 8px var(--glow);" : ""} }
.tjb-note.write { animation: tjb-write 1100ms steps(30, end) both; }
.tjb-note .q { color:var(--ink-soft); }
@keyframes tjb-write { from { clip-path: inset(-6px 100% -6px -6px); } to { clip-path: inset(-6px -6px -6px -6px); } }
@keyframes tjb-in { from { opacity:0; } to { opacity:1; } }

/* Waiting: a pen loop while TuJie reads. */
.tjb-wait { display:grid; justify-items:center; gap:14px; color:var(--ink-soft); font-family:var(--hand); font-size:18px; }
.tjb-wait svg path { fill:none; stroke:var(--pen); stroke-width:2.6; stroke-linecap:round; stroke-dasharray:240 240;
  animation: tjb-loop 1.6s ease-in-out infinite; filter:${p.stroke}; }
@keyframes tjb-loop { 0% { stroke-dashoffset:240; } 55% { stroke-dashoffset:0; } 100% { stroke-dashoffset:-240; } }
/* The elements as they stream in: written on, one under another, before the drawing. */
.tjb-draft { list-style:none; margin:2px 0 0; padding:0; display:grid; gap:3px; justify-items:start; width:min(90%, 440px);
  font-family:var(--hand); font-size:17px; line-height:1.25; color:var(--ink); }
.tjb-draft li::before { content:""; display:inline-block; width:10px; height:2px; margin:0 8px 0 0; vertical-align:middle;
  border-radius:1px; background:var(--pen); }
.tjb-draft li.write { animation: tjb-write 650ms steps(22, end) both; }
/* The selection being read: it shows through the glass, outlined, with a scan passing over it. */
.tjb-src.reading { opacity:${dark ? 0.42 : 0.6}; border-radius:6px; overflow:hidden;
  transition: opacity 80ms ease; animation: tjb-pulse 1.6s ease-in-out infinite; }
.tjb-src.reading::after { background:transparent; }
.tjb-src.reading::before { content:""; position:absolute; left:0; right:0; height:34%; top:-34%;
  background:linear-gradient(180deg, transparent, var(--glow), transparent); animation: tjb-scan 1.9s linear infinite; }
@keyframes tjb-scan { from { top:-34%; } to { top:100%; } }
@keyframes tjb-pulse { 0%, 100% { box-shadow: 0 0 0 1.5px var(--pen), 0 0 0 0 var(--glow); } 50% { box-shadow: 0 0 0 1.5px var(--pen), 0 0 22px 2px var(--glow); } }
.tjb-error { font-family:var(--hand); font-size:17px; color:var(--ink); max-width:80%; text-align:center; line-height:1.5; }

/* Toolbar: floats on the top edge, appears on hover (Raycast/Linear: quiet until wanted). */
.tjb-bar { position:absolute; top:8px; right:10px; z-index:6; display:flex; gap:2px; padding:3px;
  background:var(--chrome); border-radius:10px; backdrop-filter: blur(12px);
  box-shadow: 0 0 0 1px ${dark ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.10)"}, 0 6px 18px -6px ${p.shadow};
  opacity:0; transform:translateY(-4px); transition: opacity 160ms ease, transform 160ms ease; pointer-events:none; }
.tjb-bar.show { opacity:1; transform:none; pointer-events:auto; }
.tjb-btn { all:unset; width:28px; height:26px; display:grid; place-items:center; border-radius:7px; color:var(--chrome-ink);
  cursor:pointer; position:relative; }
.tjb-btn:hover { background:${dark ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.07)"}; }
.tjb-btn:active { transform:scale(0.94); }
.tjb-btn[aria-disabled="true"] { opacity:0.35; cursor:default; }
.tjb-btn svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.tjb-btn.text { width:auto; padding:0 8px; font-size:12px; font-weight:500; }
.tjb-sep { width:1px; margin:5px 3px; background:var(--rule); }
.tjb-ask { position:absolute; left:50%; bottom:12px; z-index:7; transform:translateX(-50%); width:min(440px, calc(100% - 40px));
  display:flex; gap:6px; padding:5px; background:var(--chrome); border-radius:12px; backdrop-filter:blur(12px);
  box-shadow: 0 0 0 1px ${dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.12)"}, 0 10px 30px -8px ${p.shadow};
  animation: tjb-in 140ms ease both; }
.tjb-ask input { flex:1; min-width:0; border:0; outline:0; background:transparent; color:var(--chrome-ink);
  font: 14px ${tokens.font.family}; padding:4px 8px; user-select:text; }
.tjb-ask input::placeholder { color:var(--ink-soft); }
.tjb-ask button { all:unset; cursor:pointer; padding:3px 10px; border-radius:8px; font-size:12.5px; font-weight:600;
  background:var(--pen); color:${dark ? "#061018" : "#fff"}; }

/* Drag handles: the board's edges move it (frameless window). */
.tjb-edge { position:absolute; z-index:5; -webkit-app-region:drag; }
.tjb-edge.t { left:0; right:0; top:0; height:9px; } .tjb-edge.b { left:0; right:0; bottom:0; height:9px; }
.tjb-edge.l { top:0; bottom:0; left:0; width:9px; } .tjb-edge.r { top:0; bottom:0; right:0; width:9px; }
.tjb-head-drag { position:absolute; left:0; top:0; height:44px; right:260px; z-index:4; -webkit-app-region:drag; }

/* ---- the renderers, re-inked for the board ---- */
${S} { color:var(--ink); font-family:var(--hand); font-size:15px; }
${S} svg { overflow:visible; }
${S} svg text { fill:var(--ink); font-family:var(--hand); }
${S} svg text[fill="${c.muted}"] { fill:var(--ink-soft); }
${S} svg text[fill="${c.added}"] { fill:var(--added); }
${S} svg rect[fill="${c.node}"], ${S} svg rect[fill="${c.speaking}"] { fill:var(--node-fill); }
${S} svg rect[stroke="${c.nodeBorder}"] { stroke:var(--pen); stroke-width:2.2px; }
${S} svg rect[stroke="${c.added}"] { stroke:var(--added); stroke-width:2.2px; }
${S} svg rect[stroke="${c.highlight}"] { stroke:var(--current); }
${S} svg line[stroke="${c.nodeBorder}"] { stroke:var(--wire); stroke-width:2px; }
${S} svg line[stroke="${c.line}"] { stroke:var(--rule); }
${S} svg marker path { fill:var(--wire); }
${S} svg path[stroke="${c.series[0]}"] { stroke:var(--pen); stroke-width:2.6px; }
${S} svg path[stroke="${c.added}"] { stroke:var(--added); stroke-width:2.2px; }
${S} svg path[stroke="${c.highlight}"] { stroke:var(--current); }
${S} svg rect[data-paper] { fill:${dark ? "rgba(12, 16, 24, 0.84)" : "rgba(255, 255, 255, 0.88)"}; }
${S} svg circle[fill="${c.highlight}"] { fill:var(--current); }
${S} svg rect, ${S} svg line, ${S} svg path, ${S} svg circle { stroke-linecap:round; stroke-linejoin:round; }
${dark ? `${S} svg rect, ${S} svg line, ${S} svg path[stroke], ${S} svg text { filter:${p.stroke}; color:var(--pen); }
${S} svg text { filter: drop-shadow(0 0 5px rgba(255,255,255,0.25)); }` : ""}
${S} ul, ${S} ol, ${S} li, ${S} p, ${S} label, ${S} span, ${S} th, ${S} td, ${S} h3, ${S} div:not(.katex *):not(pre div) {
  background-color:transparent !important; outline:none !important; color:var(--ink) !important; }
${S} li, ${S} p, ${S} label, ${S} th, ${S} td, ${S} h3 { font-family:var(--hand) !important; }
${S} ul, ${S} ol { font-size:17px !important; line-height:1.55; }
${S} li::marker { color:var(--pen); }
${S} span[style*="font-weight: 600"], ${S} th { color:var(--pen) !important; }
${S} table { border-color:var(--rule) !important; }
${S} th, ${S} td { border-color:var(--rule) !important; }
${S} tr > th:first-child { color:var(--ink) !important; }
${S} thead th { border-bottom-width:2.5px !important; }
${S} thead th:nth-child(2) { color:var(--pen) !important; border-bottom-color:var(--pen) !important; }
${S} thead th:nth-child(3) { color:var(--pen2) !important; border-bottom-color:var(--pen2) !important; }
${S} pre { background:${dark ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.45)"} !important; border-radius:10px !important;
  box-shadow: inset 0 0 0 1px var(--rule); font-size:13px !important; }
${S} pre div { border-left-color:transparent !important; }
/* CodeTrace's active line (marked inline with the highlight colour): a marker stripe. */
${S} pre div[style*="${cssRgb(c.highlight)}"] { background:${dark ? "rgba(255,210,74,0.14)" : "rgba(255,200,40,0.24)"} !important;
  border-left-color:var(--current) !important; ${dark ? "box-shadow: inset 3px 0 12px -4px var(--current);" : ""} }
${S} pre span { font-family:${tokens.font.mono} !important; }
${S} ol[style*="position: relative"] > div { background:var(--rule) !important; }
${S} li > span[aria-hidden] { background:var(--pen) !important; ${dark ? "box-shadow:0 0 8px var(--pen);" : ""} }
${S} button { font-family:${tokens.font.family} !important; background:${dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.6)"} !important;
  color:var(--ink) !important; border:1px solid var(--rule) !important; border-radius:8px !important; }
${S} button[aria-current="true"] { background:var(--pen) !important; color:${dark ? "#061018" : "#fff"} !important; border-color:var(--pen) !important; }
${S} input[type=range] { accent-color:var(--pen); }
${S} .tujie-latex, ${S} .katex { color:var(--ink) !important; }
${S} div:has(> .tujie-latex) { background:transparent !important; font-size:28px !important; ${dark ? "text-shadow:0 0 10px rgba(255,255,255,0.3);" : ""} }
/* A formula on a wide board: the plot beside the formula and its sliders, not under them. */
${S}[data-type="formula"] > div { display:grid; grid-template-columns:auto auto; column-gap:24px; align-items:center; }
${S}[data-type="formula"] > div > :not(svg) { grid-column:1; }
${S}[data-type="formula"] > div > svg { grid-column:2; grid-row:1 / span 4; }
${S} [data-element-id] { transition: filter 300ms ease; }
${S} [data-tjb-current="1"] { filter: drop-shadow(0 0 5px var(--glow)) drop-shadow(0 0 12px var(--glow)); }
${S} [data-tjb-hover="1"] { filter: drop-shadow(0 0 4px var(--pen)); }
`;
}
