// The lightboard pen: makes whatever a renderer drew appear stroke by stroke, on the timeline.
// The renderers are not changed: every part of a drawing that stands for an element is tagged
// `data-element-id` (connectors `data-edge-from` / `data-edge-to`), so this layer finds the
// strokes under each tag and, every frame, sets
// - shapes (rect, line, path, circle…): stroke-dashoffset, so the outline is drawn; fill last;
// - text (SVG or HTML): a left-to-right clip, so the words are written on;
// - with reduced motion: opacity only (a fade, at the same moments).
// Borrowed: Manim's Create/Write (outline first, then fill), Excalidraw's hand-drawn line caps.
import { easeStroke, progressOf, strokeProgress, strokeWindows, type BoardPlan, type BoardTimes } from "./timeline";

const GEOMETRY = new Set(["rect", "line", "path", "circle", "ellipse", "polyline", "polygon"]);

type Kind = "shape" | "text" | "block";

interface Stroke {
  el: HTMLElement | SVGElement;
  kind: Kind;
  length: number;
  window: [number, number];
  /** What was last applied, so a frame only touches what changed. */
  last: number;
  /** The opacity the motion layer last asked for (1 = untouched). */
  lastDim: number;
  hasMarker: boolean;
}

interface Group {
  /** Element id, or `from->to` for a connector. */
  id: string;
  edge: boolean;
  host: Element;
  strokes: Stroke[];
}

const isSvg = (el: Element): el is SVGElement => el instanceof SVGElement;

const TAGGED = "[data-element-id],[data-edge-from]";
const isTagged = (el: Element) => el.hasAttribute("data-element-id") || el.hasAttribute("data-edge-from");

/**
 * The strokes of `host` that belong to it, not to a tagged element inside it: SVG shapes and
 * texts; an HTML element with nothing tagged inside is one stroke (a list item, a label); one
 * holding tagged elements (a table row with tagged cells) is opened up child by child.
 */
export function leaves(host: Element): Element[] {
  if (!isSvg(host) && !host.querySelector(TAGGED)) return [host];
  // A tagged shape or text (an edge label) is its own stroke.
  const own = host.tagName.toLowerCase();
  if (isSvg(host) && (GEOMETRY.has(own) || own === "text")) return [host];
  const out: Element[] = [];
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (isTagged(child)) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === "defs" || tag === "marker" || tag === "style" || tag === "title") continue;
      if (isSvg(child)) {
        if (GEOMETRY.has(tag) || tag === "text") out.push(child);
        else walk(child);
      } else if (child.querySelector(TAGGED)) walk(child);
      else out.push(child);
    }
  };
  walk(host);
  return out;
}

function weightOf(el: Element, kind: Kind): number {
  if (kind === "shape") return 1;
  const chars = (el.textContent ?? "").trim().length;
  return Math.min(1.8, 0.5 + chars * 0.05);
}

function strokeOf(el: Element): Stroke {
  const tag = el.tagName.toLowerCase();
  const kind: Kind = isSvg(el) ? (GEOMETRY.has(tag) ? "shape" : "text") : "block";
  let length = 0;
  if (kind === "shape") {
    try {
      length = Math.ceil((el as SVGGeometryElement).getTotalLength());
    } catch {
      length = 0;
    }
  }
  return {
    el: el as HTMLElement | SVGElement,
    kind,
    length,
    window: [0, 1],
    last: -1,
    lastDim: 1,
    hasMarker: el.hasAttribute("marker-end"),
  };
}

/** Finds every tagged group and its strokes under `root`. */
export function collectGroups(root: Element): Group[] {
  const groups: Group[] = [];
  const add = (host: Element, id: string, edge: boolean) => {
    const strokes = leaves(host).map(strokeOf);
    const windows = strokeWindows(strokes.map((s) => weightOf(s.el, s.kind)));
    strokes.forEach((s, i) => (s.window = windows[i]!));
    groups.push({ id, edge, host, strokes });
  };
  root.querySelectorAll("[data-edge-from]").forEach((host) => {
    add(host, `${host.getAttribute("data-edge-from")}->${host.getAttribute("data-edge-to")}`, true);
  });
  root.querySelectorAll("[data-element-id]").forEach((host) => add(host, host.getAttribute("data-element-id")!, false));
  return groups;
}

const round = (p: number) => Math.round(p * 200) / 200;

/**
 * One stroke at progress `p`; `dim` is the opacity the motion layer gives its element this frame
 * (the rest of a drawing fades while one part is explained), multiplied into the pen's own.
 */
function applyStroke(stroke: Stroke, p: number, reduced: boolean, dim = 1): void {
  const value = round(p);
  const d = Math.round(dim * 100) / 100;
  if (value === stroke.last && d === stroke.lastDim) return;
  stroke.last = value;
  stroke.lastDim = d;
  const style = stroke.el.style;
  const done = () => {
    if (d < 1) style.opacity = String(d);
    else style.removeProperty("opacity");
  };
  if (reduced) {
    style.opacity = String(value * d);
    return;
  }
  if (stroke.kind === "shape") {
    const eased = easeStroke(value);
    if (value >= 1) {
      style.removeProperty("stroke-dasharray");
      style.removeProperty("stroke-dashoffset");
      style.removeProperty("fill-opacity");
      done();
      if (stroke.hasMarker) style.removeProperty("marker-end");
      return;
    }
    const len = Math.max(1, stroke.length);
    style.strokeDasharray = `${len} ${len}`;
    style.strokeDashoffset = String(len * (1 - eased));
    // The fill comes in as the outline closes.
    style.fillOpacity = String(Math.max(0, (value - 0.55) / 0.45));
    style.opacity = value > 0 ? String(d) : "0";
    if (stroke.hasMarker) style.setProperty("marker-end", value > 0.9 ? "" : "none");
    return;
  }
  // Text: written on from the left, a little ahead of a soft fade.
  if (value >= 1) {
    style.removeProperty("clip-path");
    done();
    return;
  }
  style.clipPath = writeOnClip(easeStroke(value));
  style.opacity = value > 0 ? String(Math.min(1, value * 4) * d) : "0";
}

/** Room past the text's box that the write-on never cuts: a handwritten face's last letter
 * (and a list item's bullet, on the left) overhangs the box the browser measures. */
const OVERHANG = { right: 16, left: 32 };

/**
 * The clip that writes text on from the left: `eased` 0 shows nothing, 1 the whole text and its
 * overhang (so a label is never left cut short, even if its last frame falls just before 1).
 */
export function writeOnClip(eased: number): string {
  const hidden = Math.max(0, Math.min(1, 1 - eased));
  const right = `calc(${(hidden * 100).toFixed(1)}% + ${(hidden * OVERHANG.right - OVERHANG.right).toFixed(1)}px)`;
  return `inset(-8px ${right} -8px -${OVERHANG.left}px)`;
}

/**
 * The pen over one rendered drawing. `refresh()` after the DOM changes (a stepper moved on);
 * `apply(ms)` every frame.
 */
export class DrawLayer {
  private groups: Group[] = [];

  constructor(
    private readonly root: Element,
    private plan: BoardPlan,
    private reduced: boolean,
  ) {
    this.refresh();
  }

  setPlan(plan: BoardPlan, reduced: boolean): void {
    const changed = reduced !== this.reduced;
    this.plan = plan;
    this.reduced = reduced;
    if (changed) this.reset();
  }

  refresh(): void {
    this.groups = collectGroups(this.root);
  }

  /** Clears what was applied (the motion setting changed). */
  private reset(): void {
    for (const group of this.groups) {
      for (const stroke of group.strokes) {
        stroke.last = -1;
        stroke.lastDim = 1;
        for (const prop of ["stroke-dasharray", "stroke-dashoffset", "fill-opacity", "opacity", "clip-path", "marker-end"]) {
          stroke.el.style.removeProperty(prop);
        }
      }
    }
  }

  /**
   * Draws every group as far as `t` says (the steady pen, or the voice if it is ahead). `dim`
   * (from the motion layer) gives each group's opacity while another part is being explained.
   */
  apply(t: BoardTimes, current: string | null, hovered: string | null, dim?: ((id: string, host: Element, edge: boolean) => number) | null): void {
    for (const group of this.groups) {
      const p = progressOf(this.plan, group.id, group.edge, t, this.reduced);
      const d = dim ? dim(group.id, group.host, group.edge) : 1;
      for (const stroke of group.strokes) applyStroke(stroke, this.reduced ? p : strokeProgress(p, stroke.window), this.reduced, d);
      if (!group.edge) {
        setFlag(group.host, "data-tjb-current", group.id === current && p > 0);
        setFlag(group.host, "data-tjb-hover", group.id === hovered);
      }
    }
  }
}

function setFlag(el: Element, name: string, on: boolean): void {
  if (on) {
    if (el.getAttribute(name) !== "1") el.setAttribute(name, "1");
  } else if (el.hasAttribute(name)) el.removeAttribute(name);
}
