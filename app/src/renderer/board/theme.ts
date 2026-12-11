// The board's look, after the TuJie poster (docs/design/poster/): a dark card with a white
// title and a short gradient underline, handwritten lines, key words on coloured chips, the
// Gemini gradient (blue → violet → magenta) on the selection's outline, the connector and the
// command pill. Two materials for the card:
// - "card": the poster's charcoal card (#1C1D21), chalk-white handwriting, chips;
// - "lightboard": smoked navy glass with glowing marker strokes (IBM Technology's lightboard).
// The renderers stay untouched: their colours come from theme/tokens, so this scoped sheet
// matches those values (SVG presentation attributes) or overrides inline styles (HTML).
import { ISO } from "../renderers/isoLayout";
import { tokens } from "../theme/tokens";
import { CARD_CHROME } from "./card";
import { LOGO_GRADIENT } from "./Logo";

export type BoardTheme = "card" | "lightboard";

export const THEME_KEY = "tujie.board.theme";

/** The stored choice wins; otherwise the poster's card. (The old frosted "glass" is gone.) */
export function defaultTheme(stored: string | null): BoardTheme {
  return stored === "lightboard" ? "lightboard" : "card";
}

export const otherTheme = (theme: BoardTheme): BoardTheme => (theme === "card" ? "lightboard" : "card");

/** Handwriting faces that ship with Windows, then Kai for Chinese, then a clean sans. */
export const HAND_FONT = '"Ink Free", "Segoe Print", KaiTi, STKaiti, "Segoe UI", system-ui, sans-serif';
/** The poster's sans (titles, the pill). */
export const SANS_FONT = '"Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif';

/**
 * Key-word chips (the poster's blue, olive, green, brown) with their light text, and the bright
 * marker of the same hue that lines up the element's source on the user's page.
 */
export const CHIPS = [
  { bg: "#2A4A7A", ink: "#DCE9FF", mark: "#3B9EFF" },
  { bg: "#6B5A1E", ink: "#FFF0C4", mark: "#E8B21E" },
  { bg: "#2F5E3A", ink: "#DAF5E0", mark: "#2FBF5B" },
  { bg: "#7A3E22", ink: "#FFE2D3", mark: "#FF7A3D" },
] as const;

export type Chip = (typeof CHIPS)[number];

/** The chip of the element at `index` in the spec (they take turns). */
export function chipOf(index: number): Chip {
  return CHIPS[((index % CHIPS.length) + CHIPS.length) % CHIPS.length]!;
}

/** "--chip-bg" and friends for one element's host, as inline custom properties. */
export function chipVars(chip: Chip): Record<string, string> {
  return { "--chip-bg": chip.bg, "--chip-ink": chip.ink, "--chip-mark": chip.mark };
}

const GRADIENT = `linear-gradient(90deg, ${LOGO_GRADIENT[0]}, ${LOGO_GRADIENT[1]}, ${LOGO_GRADIENT[2]})`;

interface Palette {
  card: string;
  ink: string;
  inkSoft: string;
  pen: string;
  pen2: string;
  added: string;
  wire: string;
  nodeFill: string;
  rule: string;
  current: string;
  glow: string;
  /** Marker ink's glow (lightboard only). */
  stroke: string;
}

const PALETTES: Record<BoardTheme, Palette> = {
  card: {
    card: "#1C1D21",
    ink: "#F2F3F5",
    inkSoft: "rgba(214, 218, 228, 0.62)",
    pen: "#8EC3FF",
    pen2: "#E8B21E",
    added: "#E58CF2",
    wire: "#D3D7DF",
    nodeFill: "rgba(255, 255, 255, 0.035)",
    rule: "rgba(255, 255, 255, 0.10)",
    current: "#E8B21E",
    glow: "rgba(124, 92, 255, 0.55)",
    stroke: "none",
  },
  lightboard: {
    card: "radial-gradient(120% 90% at 30% 0%, #18202e 0%, #0b0e15 75%)",
    ink: "#f4f7fb",
    inkSoft: "rgba(232, 238, 248, 0.66)",
    pen: "#5ce1ff",
    pen2: "#ffd24a",
    added: "#ff7ad9",
    wire: "#bde9ff",
    nodeFill: "rgba(92, 225, 255, 0.07)",
    rule: "rgba(255, 255, 255, 0.14)",
    current: "#ffd24a",
    glow: "rgba(92, 225, 255, 0.55)",
    stroke: "drop-shadow(0 0 1.5px currentColor) drop-shadow(0 0 7px rgba(92, 225, 255, 0.45))",
  },
};

const c = tokens.color;

/** "#ffb020" → "rgb(255, 176, 32)", as the browser writes an inline style colour. */
export function cssRgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** The whole board's style sheet for `theme`. Everything is scoped under `.tjb`. */
export function boardCss(theme: BoardTheme): string {
  const p = PALETTES[theme];
  const glowInk = theme === "lightboard";
  const S = ".tjb .tjb-draw";
  return `
.tjb { --ink:${p.ink}; --ink-soft:${p.inkSoft}; --pen:${p.pen}; --pen2:${p.pen2}; --added:${p.added};
  --wire:${p.wire}; --node-fill:${p.nodeFill}; --rule:${p.rule}; --current:${p.current}; --glow:${p.glow};
  --hand:${HAND_FONT}; --sans:${SANS_FONT}; --grad:${GRADIENT}; --settle:cubic-bezier(0.22, 0.8, 0.24, 1);
  position:absolute; inset:0; color:var(--ink); font-family:var(--sans); -webkit-font-smoothing:antialiased;
  user-select:none; overflow:hidden; pointer-events:none; }
.tjb * { box-sizing:border-box; }
[data-hit] { pointer-events:auto; }
@keyframes tjb-write { from { clip-path: inset(-6px 100% -6px -6px); } to { clip-path: inset(-6px -6px -6px -6px); } }
@keyframes tjb-in { from { opacity:0; } to { opacity:1; } }

/* ---- in place, on the user's page: the outline, the scan, the marks (never covering it) ---- */
.tjb-ringwrap { position:absolute; pointer-events:none; filter: drop-shadow(0 0 5px rgba(124, 92, 255, 0.85)) drop-shadow(0 0 14px rgba(59, 158, 255, 0.35));
  animation: tjb-in 90ms ease both; }
.tjb-ringwrap.work { animation: tjb-in 90ms ease both, tjb-breathe 1.6s ease-in-out infinite; }
.tjb-ring { position:absolute; inset:0; border-radius:10px; padding:2px;
  background: linear-gradient(115deg, ${LOGO_GRADIENT[0]}, ${LOGO_GRADIENT[1]}, ${LOGO_GRADIENT[2]}, ${LOGO_GRADIENT[1]}, ${LOGO_GRADIENT[0]});
  background-size: 300% 100%;
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
.tjb-ringwrap.work .tjb-ring { animation: tjb-shimmer 2.4s linear infinite; }
@keyframes tjb-shimmer { from { background-position: 0% 0; } to { background-position: 300% 0; } }
@keyframes tjb-breathe { 0%, 100% { opacity:0.78; } 50% { opacity:1; } }
.tjb-scanbox { position:absolute; pointer-events:none; overflow:hidden; border-radius:8px; }
.tjb-scanbox::before { content:""; position:absolute; left:0; right:0; height:26%; top:-26%;
  background: linear-gradient(180deg, transparent 0%, rgba(124, 92, 255, 0.10) 60%, rgba(59, 158, 255, 0.16) 100%);
  border-bottom: 2px solid rgba(124, 92, 255, 0.55); mix-blend-mode: multiply; animation: tjb-scan 2.2s ease-in-out infinite; }
@keyframes tjb-scan { from { top:-26%; } to { top:100%; } }
.tjb-mark { position:absolute; pointer-events:none; border-radius:3px; opacity:0; transition: opacity 260ms ease, background-color 260ms ease; }
.tjb-mark.seen { opacity:0.55; border-bottom: 2px solid var(--m); }
.tjb-mark.on { opacity:1; background: color-mix(in srgb, var(--m) 22%, transparent); border-bottom: 3px solid var(--m);
  box-shadow: 0 7px 10px -8px var(--m); mix-blend-mode: multiply; }
.tjb-mark.big.on { background: transparent; box-shadow: 0 0 0 2px var(--m), 0 0 16px 0 var(--m); border-bottom: 0; mix-blend-mode: normal; }
.tjb-word { position:absolute; pointer-events:none; border-radius:3px; background: color-mix(in srgb, var(--m) 36%, transparent);
  mix-blend-mode: multiply; transition: left 90ms linear, width 90ms linear; }

/* The connector, selection → card. */
.tjb-wire { position:absolute; inset:0; overflow:visible; pointer-events:none; }
.tjb-wire path { fill:none; stroke-width:1.6; stroke-linecap:round; stroke-dasharray:1; stroke-dashoffset:1;
  animation: tjb-wire 520ms ease-out 120ms forwards; filter: drop-shadow(0 0 4px rgba(124, 92, 255, 0.6)); }
.tjb-wire circle { animation: tjb-in 300ms ease both; filter: drop-shadow(0 0 4px rgba(124, 92, 255, 0.8)); }
@keyframes tjb-wire { to { stroke-dashoffset:0; } }

/* ---- the card ---- */
.tjb-card { position:absolute; background:${p.card}; border-radius:16px; color:var(--ink); overflow:hidden;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07), 0 26px 60px -18px rgba(0, 0, 0, 0.7), 0 8px 22px -12px rgba(0, 0, 0, 0.55);
  transition: left 380ms var(--settle), top 380ms var(--settle), width 380ms var(--settle), height 380ms var(--settle); animation: tjb-card 240ms ease-out both; }
@keyframes tjb-card { from { opacity:0; transform: translateY(6px) scale(0.985); } to { opacity:1; transform:none; } }
.tjb-head { position:absolute; left:0; right:0; top:0; padding:16px 20px 0; display:flex; align-items:flex-start; gap:10px; }
.tjb-head svg { flex:none; margin-top:1px; }
.tjb-headtext { min-width:0; flex:1; }
.tjb-title { margin:0; font: 700 22px/1.3 var(--sans); color:#ffffff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.tjb-title.write { animation: tjb-write 900ms steps(28, end) both; }
.tjb-underline { width:62px; height:3px; border-radius:2px; background:var(--grad); margin-top:7px; animation: tjb-under 600ms ease-out both; transform-origin:left; }
@keyframes tjb-under { from { transform: scaleX(0); } to { transform: none; } }
.tjb-badge { font: 600 10px/1 var(--sans); letter-spacing:.06em; text-transform:uppercase; color:var(--ink-soft);
  border:1px solid var(--rule); border-radius:999px; padding:3px 7px; white-space:nowrap; margin-top:4px; }
.tjb-body { position:absolute; left:20px; right:20px; display:flex; overflow:auto; scrollbar-width:none; }
.tjb-body::-webkit-scrollbar { display:none; }
.tjb-fit { margin:auto; }
/* The takeaway: one or two handwritten lines under the drawing, its key terms on their chips. */
.tjb-take { margin:14px 0 2px; width:0; min-width:max(100%, 240px); font: 15px/1.7 var(--hand); color:var(--ink); text-align:left;
  /* As wide as the drawing above it (the grid column it sets), never under 240 px. */
  animation: tjb-in 500ms ease 700ms both; }
.tjb-chip { background:var(--chip-bg); color:var(--chip-ink); border-radius:6px; padding:1px 7px; margin:0 1px;
  box-decoration-break:clone; -webkit-box-decoration-break:clone; transition: box-shadow 260ms ease; }
.tjb-chip.now { box-shadow: 0 0 0 1.5px var(--chip-mark), 0 0 12px -2px var(--chip-mark); }
/* The chip being said glows with each spoken word: only this glow's opacity changes per frame. */
.tjb-chip { position:relative; }
.tjb-chip::after { content:""; position:absolute; inset:-3px -2px; border-radius:8px; pointer-events:none;
  box-shadow: 0 0 0 1.5px var(--chip-mark), 0 0 16px 2px var(--chip-mark); opacity:var(--beat, 0); }
.tjb-foot { position:absolute; left:20px; right:20px; bottom:10px; min-height:24px; display:flex; align-items:baseline; gap:8px;
  font-family:var(--hand); font-size:17px; white-space:nowrap; overflow:hidden; }
.tjb-foot .q { font: italic 14px var(--sans); color:var(--ink-soft); overflow:hidden; text-overflow:ellipsis; }
.tjb-foot .say { color:var(--ink); overflow:hidden; text-overflow:ellipsis; }
.tjb-foot .say.write { animation: tjb-write 1100ms steps(30, end) both; }
.tjb-foot .arrow { color:var(--chip-mark, var(--pen)); }

/* Reel-style captions: the words being spoken, a short line at a time. The word being said pops
   in on the logo's gradient; the ones still to come wait, faint. Only transform and opacity move. */
.tjb-cap { display:flex; flex-wrap:nowrap; align-items:baseline; gap:0 .3em; min-width:0; overflow:hidden;
  font: 800 19px/1.25 var(--sans); letter-spacing:-.005em; color:var(--ink); white-space:nowrap;
  animation: tjb-cap-in 240ms var(--settle) both; }
.tjb-cap.cjk { gap:0; }
.tjb-cap .w { display:inline-block; transform-origin:50% 80%; }
.tjb-cap .w.next { opacity:.3; }
.tjb-cap .w.now { background:var(--grad); -webkit-background-clip:text; background-clip:text; color:transparent;
  animation: tjb-pop 260ms cubic-bezier(.3,1.6,.5,1) both; }
.tjb-cap.big { flex-wrap:wrap; justify-content:center; text-align:center; white-space:normal; max-width:540px;
  font-size:27px; line-height:1.3; gap:.12em .34em; font-style:normal; }
.tjb-cap.big.cjk { gap:.12em 0; }
.tjb-cap.big.write { display:block; color:var(--ink); animation: tjb-cap-in 420ms var(--settle) both; }
.tjb-cap.still, .tjb-cap.still .w { animation:none !important; }
@keyframes tjb-pop { 0% { transform: translateY(5px) scale(.72); opacity:.35; } 100% { transform:none; opacity:1; } }
@keyframes tjb-cap-in { 0% { transform: translateY(8px); opacity:0; } 100% { transform:none; opacity:1; } }
.tjb-wait.hook { gap:16px; font-style:normal; padding:6px 4px; }
.tjb-wait-note { display:flex; align-items:center; gap:8px; font: italic 13px var(--sans); color:var(--ink-soft); }

/* Waiting: a pen loop while TuJie reads, then the elements as they stream in. */
.tjb-wait { display:grid; justify-items:center; gap:12px; color:var(--ink-soft); font: italic 14px var(--sans); }
.tjb-wait svg path { fill:none; stroke:url(#tjb-grad); stroke-width:2.8; stroke-linecap:round; stroke-dasharray:240 240;
  animation: tjb-loop 1.6s ease-in-out infinite; }
@keyframes tjb-loop { 0% { stroke-dashoffset:240; } 55% { stroke-dashoffset:0; } 100% { stroke-dashoffset:-240; } }
.tjb-draft { list-style:none; margin:2px 0 0; padding:0; display:grid; gap:6px; justify-items:start; width:min(100%, 440px);
  font: normal 18px/1.25 var(--hand); color:var(--ink); }
.tjb-draft li { display:flex; align-items:baseline; gap:8px; }
.tjb-draft li::before { content:"\\2192"; color:var(--pen); font-family:var(--sans); }
.tjb-draft li.write { animation: tjb-write 650ms steps(22, end) both; }
/* The numbers race: a table column worked out for one example, bars growing one after another. */
.tjb-race { margin:14px 0 0; padding:12px 14px 10px; width:min(100%, 520px); border-radius:12px;
  background:rgba(255, 255, 255, 0.04); border:1px solid rgba(255, 255, 255, 0.1); animation: tjb-race-in 260ms ease both; }
.tjb-race figcaption { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 10px; margin-bottom:8px; }
.tjb-race figcaption b { font: 600 15px var(--sans); color:#fff; }
.tjb-race figcaption span { font: 13px var(--sans); color:#aeb3bd; }
.tjb-race ol { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:auto 1fr auto; gap:7px 10px; align-items:center; }
.tjb-race li { display:contents; }
.tjb-race-label { font: 13.5px var(--sans); color:#dfe2e8; white-space:nowrap; max-width:180px; overflow:hidden; text-overflow:ellipsis; }
.tjb-race-track { height:12px; border-radius:6px; background:rgba(255, 255, 255, 0.07); overflow:hidden; }
.tjb-race-track i { display:block; height:100%; border-radius:6px; background:var(--grad); transform-origin:left;
  animation: tjb-race-grow 900ms cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(var(--i) * 140ms + 120ms); }
.tjb-race-value { font: 600 13.5px var(--sans); color:#fff; font-variant-numeric: tabular-nums; text-align:right; white-space:nowrap;
  animation: tjb-race-in 300ms ease both; animation-delay: calc(var(--i) * 140ms + 700ms); }
@keyframes tjb-race-grow { from { transform:scaleX(0); } to { transform:scaleX(1); } }
@keyframes tjb-race-in { from { opacity:0; transform:translateY(3px); } to { opacity:1; transform:none; } }
@media (prefers-reduced-motion: reduce) { .tjb-race, .tjb-race-track i, .tjb-race-value { animation:none; } }
.tjb-failed { display:flex; flex-direction:column; align-items:center; gap:14px; padding:8px 0; }
.tjb-error { font-family:var(--hand); font-size:19px; color:var(--ink); max-width:90%; margin:0; text-align:center; line-height:1.45; }
.tjb-retry { display:inline-flex; align-items:center; gap:8px; padding:9px 18px; border:0; border-radius:10px; cursor:pointer;
  font: 600 14px var(--sans); color:#fff; background:var(--grad); box-shadow: 0 8px 22px -10px rgba(124, 92, 255, 0.8);
  transition: transform 140ms ease, filter 140ms ease; }
.tjb-retry:hover { transform:translateY(-1px); filter:brightness(1.08); }
.tjb-retry:focus-visible { outline:2px solid #fff; outline-offset:2px; }
.tjb-retry svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round; }
.tjb-retry-small { align-self:flex-start; margin-top:12px; padding:6px 12px; font-size:13px; border-radius:8px; }
.tjb-hint { margin:0; font: 13.5px var(--sans); color:var(--ink-soft); }

/* The card's tools: quiet in its corner until the pointer is on the card. */
.tjb-bar { position:absolute; top:12px; right:12px; z-index:6; display:flex; gap:2px; padding:3px;
  background:rgba(40, 42, 50, 0.92); border-radius:10px; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 6px 18px -6px rgba(0, 0, 0, 0.6);
  opacity:0; transform:translateY(-4px); transition: opacity 160ms ease, transform 160ms ease; pointer-events:none; }
.tjb-bar.show { opacity:1; transform:none; pointer-events:auto; }
.tjb-btn { all:unset; width:28px; height:26px; display:grid; place-items:center; border-radius:7px; color:#e6e8ee; cursor:pointer; position:relative; }
.tjb-btn:hover { background:rgba(255, 255, 255, 0.10); }
.tjb-btn:active { transform:scale(0.94); }
.tjb-btn[aria-disabled="true"] { opacity:0.35; cursor:default; }
.tjb-btn svg { width:16px; height:16px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.tjb-sep { width:1px; margin:5px 3px; background:var(--rule); }

/* ---- the command pill ---- */
.tjb-pill { position:absolute; display:flex; align-items:center; gap:6px; padding:0 8px 0 12px; border-radius:999px;
  border:1.5px solid transparent; background: linear-gradient(#0d0e14, #0d0e14) padding-box, var(--grad) border-box;
  box-shadow: 0 0 16px -2px rgba(59, 158, 255, 0.5), 0 0 26px -6px rgba(224, 64, 200, 0.5), 0 12px 30px -10px rgba(0, 0, 0, 0.7);
  color:#e8eaf0; font: 14px var(--sans); animation: tjb-in 200ms ease both; }
.tjb-pill-text { flex:1; min-width:0; padding:0 6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:#e8eaf0; }
.tjb-pill-text .dim { color:rgba(214, 218, 228, 0.6); }
.tjb-wave { flex:1; min-width:0; height:26px; display:flex; align-items:center; gap:3px; padding:0 6px; overflow:hidden; }
.tjb-wave i { flex:none; width:3px; height:5px; border-radius:2px; }
.tjb-wave.on i { animation: tjb-wave 820ms ease-in-out infinite alternate; }
@keyframes tjb-wave { from { height:4px; } to { height:var(--h); } }
/* Listening: the bars follow the microphone (their scale is set every frame). */
.tjb-wave.listen i { height:24px; transform:scaleY(0.12); transform-origin:center; will-change:transform; }
.tjb-pbtn { all:unset; flex:none; width:32px; height:32px; display:grid; place-items:center; border-radius:50%; color:#c9cdd6; cursor:pointer; }
.tjb-pbtn:hover { background:rgba(255, 255, 255, 0.09); color:#fff; }
.tjb-pbtn[aria-pressed="true"] { color:#fff; background:rgba(124, 92, 255, 0.28); }
.tjb-pbtn svg { width:17px; height:17px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
.tjb-pbtn .tjb-cc-text { fill:currentColor; stroke:none; font: 700 7.6px var(--sans); letter-spacing:.2px; }
/* The language: a globe, then Auto | 中 | EN, the chosen one on the gradient. */
.tjb-langs { flex:none; display:flex; align-items:center; gap:2px; padding:3px 4px 3px 8px; border-radius:999px;
  background:rgba(255, 255, 255, 0.05); border:1px solid rgba(255, 255, 255, 0.14); color:#c9cdd6; }
.tjb-langs > svg { width:15px; height:15px; margin-right:3px; fill:none; stroke:currentColor; stroke-width:1.6; }
.tjb-langopt { all:unset; cursor:pointer; min-width:22px; text-align:center; padding:3px 8px; border-radius:999px; font: 600 12.5px var(--sans); color:#c9cdd6; }
.tjb-langopt:hover { color:#fff; background:rgba(255, 255, 255, 0.08); }
.tjb-langopt[aria-checked="true"] { color:#fff; background:var(--grad); }
.tjb-ask { position:absolute; display:flex; gap:6px; padding:5px; border-radius:14px; background:#13141a;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12), 0 14px 34px -10px rgba(0, 0, 0, 0.7); animation: tjb-in 140ms ease both; }
.tjb-ask input { flex:1; min-width:0; border:0; outline:0; background:transparent; color:#f2f3f5; font: 14px var(--sans); padding:4px 8px; user-select:text; }
.tjb-ask input::placeholder { color:rgba(214, 218, 228, 0.5); }
.tjb-ask button { all:unset; cursor:pointer; padding:4px 12px; border-radius:9px; font: 600 12.5px var(--sans); color:#fff; background:var(--grad); }

/* ---- the renderers, re-inked for the card ---- */
${S} { color:var(--ink); font-family:var(--hand); font-size:15px; }
${S} svg { overflow:visible; }
${S} svg text { fill:var(--ink); font-family:var(--hand); }
${S} svg text[fill="${c.muted}"] { fill:var(--ink-soft); }
${S} svg text[fill="${c.added}"] { fill:var(--added); }
${S} svg rect[fill="${c.node}"], ${S} svg rect[fill="${c.speaking}"] { fill:var(--node-fill); }
${S} svg rect[stroke="${c.nodeBorder}"] { stroke:var(--pen); stroke-width:2px; }
/* Every box edged in its element's chip colour: the colour its source line is underlined in. */
${S} [data-element-id] > rect[stroke="${c.nodeBorder}"] { stroke:var(--chip-mark, var(--pen)); }
/* Never under the minimum (renderers' own small sizes): 12.1 px here is 14 px on screen. */
${S} svg text[font-size="10"], ${S} svg text[font-size="11"] { font-size:12.1px; }
${S} [style*="font-size: 10px"], ${S} [style*="font-size: 11px"], ${S} [style*="font-size: 12px"] { font-size:12.1px !important; }
${S} svg rect[stroke="${c.added}"] { stroke:var(--added); stroke-width:2px; }
${S} svg rect[stroke="${c.highlight}"] { stroke:var(--current); }
${S} svg line[stroke="${c.nodeBorder}"] { stroke:var(--wire); stroke-width:2px; }
${S} svg line[stroke="${c.line}"] { stroke:var(--rule); }
${S} svg marker path { fill:var(--wire); }
${S} svg path[stroke="${c.series[0]}"] { stroke:var(--pen); stroke-width:2.6px; }
${S} svg path[stroke="${c.added}"] { stroke:var(--added); stroke-width:2.2px; }
${S} svg path[stroke="${c.highlight}"] { stroke:var(--current); }
${S} svg rect[data-paper] { fill:rgba(18, 19, 23, 0.86); }
${S} svg circle[fill="${c.highlight}"] { fill:var(--current); }
${S} svg rect, ${S} svg line, ${S} svg path, ${S} svg circle { stroke-linecap:round; stroke-linejoin:round; }
${glowInk ? `${S} svg rect, ${S} svg line, ${S} svg path[stroke], ${S} svg text { filter:${p.stroke}; color:var(--pen); }
${S} svg text { filter: drop-shadow(0 0 5px rgba(255,255,255,0.25)); }` : ""}
${S} ul, ${S} ol, ${S} li, ${S} p, ${S} label, ${S} span, ${S} th, ${S} td, ${S} h3, ${S} div:not(.katex *):not(pre div) {
  background-color:transparent !important; outline:none !important; color:var(--ink) !important; }
${S} li, ${S} p, ${S} label, ${S} th, ${S} td, ${S} h3 { font-family:var(--hand) !important; }
${S} ul, ${S} ol { font-size:18px !important; line-height:1.6; }
${S} li::marker { color:var(--pen); }
${S} span[style*="font-weight: 600"], ${S} th { color:var(--pen) !important; }
${S} table { border-color:var(--rule) !important; }
${S} th, ${S} td { border-color:var(--rule) !important; }
${S} tr > th:first-child { color:var(--ink) !important; }
${S} thead th { border-bottom-width:2.5px !important; }
${S} thead th:nth-child(2) { color:var(--pen) !important; border-bottom-color:var(--pen) !important; }
${S} thead th:nth-child(3) { color:var(--pen2) !important; border-bottom-color:var(--pen2) !important; }
${S} pre { background:rgba(255,255,255,0.04) !important; border-radius:10px !important;
  box-shadow: inset 0 0 0 1px var(--rule); font-size:13px !important; }
${S} pre div { border-left-color:transparent !important; }
/* CodeTrace's active line (marked inline with the highlight colour): a marker stripe. */
${S} pre div[style*="${cssRgb(c.highlight)}"] { background:rgba(232,178,30,0.16) !important; border-left-color:var(--current) !important; }
${S} pre span { font-family:${tokens.font.mono} !important; }
${S} ol[style*="position: relative"] > div { background:var(--rule) !important; }
${S} li > span[aria-hidden] { background:var(--pen) !important; ${glowInk ? "box-shadow:0 0 8px var(--pen);" : ""} }
${S} button { font-family:var(--sans) !important; background:rgba(255,255,255,0.06) !important;
  color:var(--ink) !important; border:1px solid var(--rule) !important; border-radius:8px !important; }
${S} button[aria-current="true"] { background:var(--pen) !important; color:#0b1220 !important; border-color:var(--pen) !important; }
${S} input[type=range] { accent-color:var(--pen); }
${S} .tujie-latex, ${S} .katex { color:var(--ink) !important; }
${S} div:has(> .tujie-latex) { background:transparent !important; font-size:28px !important; }
/* KaTeX's display margins (1em each side) leave a big gap on a card: the box's padding is enough. */
${S} .tujie-latex .katex-display { margin:0 !important; }
/* A formula on a wide card: the plot beside the formula and its sliders, not under them. */
/* A formula on a wide card: the plot beside the formula and its sliders, not under them. The
   left column may shrink (min 0), so a long equation fits instead of pushing the card wide.
   On a narrower card (data-layout="stack") the plot goes under the equation. */
${S}[data-type="formula"] > div[data-layout="side"] { display:grid; grid-template-columns:minmax(0, 1fr) auto; column-gap:24px; align-items:center; }
${S}[data-type="formula"] > div[data-layout="side"] > :not(svg) { grid-column:1; min-width:0; }
${S}[data-type="formula"] > div > svg { grid-column:2; grid-row:1 / span 4; }

/* The element the voice is on: its key word on its chip (the colour its source lines are marked in). */
${S} [data-element-id] { transition: filter 300ms ease; }
${S} [data-element-id][data-tjb-current="1"] rect:not([data-paper]) { fill:var(--chip-bg) !important; stroke:var(--chip-mark) !important; }
${S} [data-element-id][data-tjb-current="1"] text { fill:var(--chip-ink) !important; }
${S} [data-element-id][data-tjb-current="1"]:not(g):not(svg) { background-color:var(--chip-bg) !important; color:var(--chip-ink) !important;
  border-radius:6px; box-shadow: 0 0 0 3px var(--chip-bg); }
${S} [data-element-id][data-tjb-current="1"]:not(g):not(svg) * { color:var(--chip-ink) !important; }
${S} [data-element-id][data-tjb-current="1"] { filter: drop-shadow(0 0 8px color-mix(in srgb, var(--chip-mark) 55%, transparent)); }
${S} [data-element-id][data-tjb-hover="1"] { filter: drop-shadow(0 0 5px var(--pen)); }

/* ---- the block scene (renderers/IsoFlow): each step a block in its chip colour, tokens on the wires ---- */
${S} .tji .tji-top { fill:color-mix(in srgb, var(--chip-mark, var(--pen)) 82%, #ffffff); stroke:color-mix(in srgb, var(--chip-mark, var(--pen)) 60%, #ffffff); stroke-width:1px; }
${S} .tji .tji-left { fill:color-mix(in srgb, var(--chip-mark, var(--pen)) 62%, #0d0f14); stroke:color-mix(in srgb, var(--chip-mark, var(--pen)) 75%, #ffffff); stroke-width:1px; }
${S} .tji .tji-right { fill:color-mix(in srgb, var(--chip-mark, var(--pen)) 40%, #0d0f14); stroke:color-mix(in srgb, var(--chip-mark, var(--pen)) 70%, #ffffff); stroke-width:1px; }
${S} .tji .added .tji-top, ${S} .tji .added .tji-left, ${S} .tji .added .tji-right { stroke-dasharray:4 3; fill-opacity:.55; }
${S} .tji text.tji-num { fill:color-mix(in srgb, var(--chip-mark, var(--pen)) 35%, #0d0f14) !important; font: 700 15px var(--sans); filter:none; }
${S} .tji .tji-floor { fill:color-mix(in srgb, var(--chip-mark, var(--pen)) 22%, transparent); stroke:none; }
/* Hidden by stroke-opacity, not opacity: the pen writes opacity inline when it dims the rest. */
${S} .tji .tji-ring { fill:none; stroke:var(--chip-mark, var(--pen)); stroke-width:1.6px; stroke-opacity:0; }
${S} .tji .tji-block { transition: transform 420ms cubic-bezier(.2,.9,.3,1.15); }
${S} .tji text.tji-term { fill:var(--ink-soft); }
${S} .tji text.tji-note { fill:var(--added); }
${S} .tji .tji-line { fill:none; stroke:var(--wire); stroke-width:2px; stroke-opacity:.7; }
${S} .tji .loop .tji-line { stroke:var(--added); stroke-dasharray:5 5; }
${S} .tji .tji-head { fill:var(--wire); }
${S} .tji .tji-token { fill:${LOGO_GRADIENT[2]}; stroke:none; filter: drop-shadow(0 0 4px ${LOGO_GRADIENT[2]}); }
${S} .tji .tji-wire:nth-of-type(2n) .tji-token { fill:${LOGO_GRADIENT[1]}; filter: drop-shadow(0 0 4px ${LOGO_GRADIENT[1]}); }
/* The step being said rises off the floor, a ring pulsing out under it. */
${S} .tji [data-tjb-current="1"] .tji-block { transform: translateY(-${ISO.lift}px); }
${S} .tji [data-tjb-current="1"] .tji-ring { animation: tji-ring 1.3s ease-out infinite; transform-box: fill-box; transform-origin: center; }
${S} .tji [data-tjb-current="1"] .tji-floor { fill:color-mix(in srgb, var(--chip-mark, var(--pen)) 34%, transparent); }
@keyframes tji-ring { 0% { stroke-opacity:.85; transform: scale(.75); } 100% { stroke-opacity:0; transform: scale(1.35); } }
@media (prefers-reduced-motion: reduce) { ${S} .tji .tji-block { transition:none; } ${S} .tji [data-tjb-current="1"] .tji-ring { animation:none; stroke-opacity:.6; } }
.tjb-figure { position:absolute; inset:0; pointer-events:none; }

/* ---- motion (renderer/motion): the overlay over the drawing, the lesson, the card's sheen ---- */
.tjm-box { position:absolute; inset:0; pointer-events:none; z-index:2; }
.tjm { position:absolute; inset:0; overflow:visible; }
.tjm-halo { filter: drop-shadow(0 0 5px rgba(124, 92, 255, 0.8)) drop-shadow(0 0 13px rgba(59, 158, 255, 0.35)); }
.tjm-comet-glow { filter: blur(3px); }
.tjm-comet { filter: drop-shadow(0 0 4px rgba(224, 64, 200, 0.85)); }
.tjm-head { filter: drop-shadow(0 0 4px #ffffff) drop-shadow(0 0 9px rgba(224, 64, 200, 0.95)); }
.tjm-dot { filter: drop-shadow(0 0 6px rgba(224, 64, 200, 0.9)); }
.tjm-trace path { filter: drop-shadow(0 0 4px rgba(124, 92, 255, 0.8)); }
.tjm-text { font-family:var(--hand); }
.tjm-callout rect, .tjm-compare rect { filter: drop-shadow(0 6px 10px rgba(0, 0, 0, 0.5)); }
.tjm-ghost rect { filter: drop-shadow(0 0 8px rgba(124, 92, 255, 0.7)); }
/* A formula's symbol while its meaning is explained. */
.tjm-lit { color:var(--chip-mark) !important; text-shadow: 0 0 10px var(--chip-mark); transform-origin: 50% 70%; transition: color 220ms ease; }

/* The lesson: big under the title first, then a compact line above the drawing. */
.tjb-intro { position:absolute; left:20px; right:20px; top:${CARD_CHROME.head - 6}px; z-index:5; pointer-events:none; transform-origin:0 0; }
.tjb-intro .hook { margin:0; font: 22px/1.34 var(--hand); color:#ffffff; }
.tjb-intro .analogy { margin:10px 0 0; font: 16px/1.45 var(--hand); color:var(--ink-soft); }
.tjb-intro .under, .tjb-lesson .under { height:3px; border-radius:2px; background:var(--grad); transform-origin:left; transform:scaleX(0); }
.tjb-intro .under { width:min(70%, 240px); margin-top:8px; }
.tjb-lesson { width:0; min-width:100%; margin:0 0 12px; font: 14px/1.4 var(--hand); color:#ffffff; }
.tjb-lesson .under { width:64px; height:2px; margin-top:4px; }
.tjb-intro .w, .tjb-lesson .w { display:inline-block; white-space:pre; }

/* While the voice speaks: a slow gradient sheen round the card's edge (one rotating layer). */
.tjb-sheen { position:absolute; inset:0; border-radius:16px; padding:1.5px; pointer-events:none; z-index:7; overflow:hidden; opacity:0;
  transition: opacity 600ms ease;
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }
.tjb-sheen i { position:absolute; left:50%; top:50%; width:260%; aspect-ratio:1; margin:-130% 0 0 -130%;
  background: conic-gradient(from 0deg, transparent 0 52%, ${LOGO_GRADIENT[0]} 66%, ${LOGO_GRADIENT[1]} 78%, ${LOGO_GRADIENT[2]} 88%, transparent 98%);
  animation: tjb-spin 4.2s linear infinite; }
.tjb-card[data-speaking="1"] .tjb-sheen { opacity:0.75; }
@keyframes tjb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .tjb-sheen i { animation:none; } .tjb-card { transition:none; } }
.tjb-figure g[data-element-id] { pointer-events:auto; }
/* On a real figure the part being explained keeps showing through: a tint, not the chip itself. */
.tjb .tjb-figure [data-element-id][data-tjb-current="1"] rect:not([data-paper]) { fill:color-mix(in srgb, var(--chip-mark) 12%, transparent) !important; }
`;
}
