// Design tokens: change a colour or size here and every renderer follows.
export const tokens = {
  color: {
    ink: "#1f2328",
    muted: "#59636e",
    surface: "#ffffff",
    subtle: "#f6f8fa",
    line: "#d0d7de",
    node: "#eef4ff",
    nodeBorder: "#3b6fd8",
    accent: "#3b6fd8",
    accentInk: "#ffffff",
    added: "#8a5cf6",
    highlight: "#ffb020",
    highlightFill: "rgba(255, 214, 102, 0.28)",
    speaking: "#fff4cc",
    good: "#1a7f37",
    error: "#c62828",
    /** Two series colours for side-by-side comparisons and plots. */
    series: ["#3b6fd8", "#d9822b"],
  },
  /** The glass: a teacher's pen over the real document. */
  glass: {
    pen: "#d6336c",
    halo: "rgba(255, 255, 255, 0.92)",
    /** A faint sheet behind each note, so it reads over text, pictures or dark pages. */
    paper: "rgba(255, 255, 255, 0.9)",
    mark: "rgba(255, 212, 59, 0.38)",
    markNow: "rgba(255, 196, 0, 0.62)",
    handwriting: '"Ink Free", "Segoe Print", "Comic Sans MS", cursive',
    brush: 'KaiTi, STKaiti, "楷体", "Microsoft YaHei", serif',
  },
  font: {
    family: '"Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
    mono: '"Cascadia Code", Consolas, "Courier New", monospace',
    size: { small: 11, body: 13, title: 16 },
  },
  node: { width: 120, height: 56, radius: 10, gap: 36 },
  space: { xs: 4, s: 8, m: 12, l: 16 },
  radius: 8,
} as const;

export const color = tokens.color;
