// The motion layer: plays a MotionFrame (motionAt.ts) on a rendered drawing. Like the pen
// (board/draw.ts) it never changes the renderers: it finds what each element is by its
// `data-element-id` (connectors by `data-edge-from` / `data-edge-to`), measures it once per beat,
// and every frame only writes transform and opacity on the drawing's elements, and transform,
// opacity and stroke-dashoffset on its own overlay (an SVG over the drawing):
// - halos: a soft gradient ring around each target (focus, flow's arrival, show);
// - the comet: a glowing gradient pulse along the real connector between two elements;
// - a callout: a chip in the element's colour sliding out on a short leader line;
// - compare: the two targets slid side by side, the difference on a chip between them;
// - count: the target's number ticking up (its text, restored after);
// - trace: an outline drawn on in the gradient, then its key point pulsing;
// - transform: a ghost of A carried onto B, cross-fading;
// - the hold: a spark circling each halo while the line is said; on a real figure (a `stage`)
//   the part being said spotlit (the rest of the figure veiled a little) and a comet running down
//   its note's arrow to it, again and again.
// A formula's variable is found in the typeset formula too: its symbol lights up and the
// callout comes out of it.
import { lerp } from "./ease";
import { kneeOf, pointAlong, trackOf, type Pt, type Track } from "./geometry";
import type { MotionFrame } from "./motionAt";
import { textWidth, wrapText } from "../primitives/textFit";
import { LOGO_GRADIENT } from "../board/Logo";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Target {
  hosts: Element[];
  /** Where it is: its first part (an element may stand in several places, as a table's cells). */
  rect: Rect;
  /** Each place it stands in: touching hosts (a row's cells) are one part. */
  parts: Rect[];
  /** A formula variable's symbol in the typeset formula. */
  symbol: { el: HTMLElement; rect: Rect } | null;
  mark: string;
  bg: string;
  ink: string;
  /** A figure tour's callout: the part outlined on the figure, its note, the arrow between. */
  fig: FigureParts | null;
}

interface FigureParts {
  box: Rect | null;
  note: Rect | null;
  arrow: Track | null;
}

export interface MotionLayerOptions {
  /** Formula variables: element id → the symbol it is in the formula. */
  symbols?: Map<string, string>;
  /** The overlay's text size (its own px). */
  fontSize: number;
  /**
   * The least opacity the rest of the drawing fades to while a line is said. A figure tour's
   * notes lie on the real page: faded far, a dark note turns into an empty grey box.
   */
  restFloor?: number;
  /** No callout chips: a figure tour's own notes already label each part. */
  noCallouts?: boolean;
  /**
   * A real figure under the drawing (the overlay's px): while a line is said, the part it is
   * about is spotlit and the rest of this area veiled a little.
   */
  stage?: Rect | null;
}

/** How dark the veil over the rest of a figure gets (its opacity at full spot). */
export const VEIL_OPACITY = 0.3;

const NS = "http://www.w3.org/2000/svg";
const MAX_HALOS = 6;
let uid = 0;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.appendChild(el);
  return el;
}

/** Writes an attribute or style only when it changed (a frame touches only what moves). */
function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
function setStyle(el: HTMLElement | SVGElement, name: string, value: string | null, important = false): void {
  if (value === null) {
    if (el.style.getPropertyValue(name)) el.style.removeProperty(name);
    return;
  }
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value, important ? "important" : "");
}

const r2 = (n: number) => Math.round(n * 100) / 100;

const pathOf = (points: Pt[]) => points.map((p, i) => `${i === 0 ? "M" : "L"}${r2(p.x)} ${r2(p.y)}`).join(" ");


function roundRectPoints(r: Rect, radius = 7): Pt[] {
  const k = Math.min(radius, r.width / 2, r.height / 2);
  const pts: Pt[] = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let i = 0; i <= 4; i += 1) {
      const t = from + (i / 4) * (Math.PI / 2);
      pts.push({ x: cx + Math.cos(t) * k, y: cy + Math.sin(t) * k });
    }
  };
  // Clockwise from the top-left, as a pen goes round a box.
  corner(r.x + k, r.y + k, Math.PI);
  corner(r.x + r.width - k, r.y + k, -Math.PI / 2);
  corner(r.x + r.width - k, r.y + r.height - k, 0);
  corner(r.x + k, r.y + r.height - k, Math.PI / 2);
  pts.push({ ...pts[0]! });
  return pts;
}

const union = (rects: Rect[]): Rect => {
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.width));
  const y2 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
};

/** Rects that touch (within a few px) merged, in the order of their first member. */
function clusters(rects: Rect[]): Rect[] {
  const touch = (a: Rect, b: Rect) =>
    a.x - 6 <= b.x + b.width && b.x - 6 <= a.x + a.width && a.y - 6 <= b.y + b.height && b.y - 6 <= a.y + a.height;
  const out: Rect[] = [];
  for (const r of rects) {
    let merged = r;
    for (let i = out.length - 1; i >= 0; i -= 1) {
      if (touch(out[i]!, merged)) {
        merged = union([out[i]!, merged]);
        out.splice(i, 1);
      }
    }
    out.push(merged);
  }
  // Keep the first host's part first.
  const first = rects[0]!;
  out.sort((a, b) => Number(touch(b, first)) - Number(touch(a, first)));
  return out;
}

const grown = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + by * 2, height: r.height + by * 2 });

const NUMBER = /-?\d[\d,]*(?:\.\d+)?/;

interface Counted {
  node: Text;
  original: string;
  prefix: string;
  suffix: string;
  value: number;
  decimals: number;
  grouped: boolean;
}

export class MotionLayer {
  private readonly id = `tjm${(uid += 1)}`;
  private targets = new Map<string, Target>();
  private edges = new Map<string, Track>();
  /** The drawing itself (the overlay's px): callouts and slides stay inside it. */
  private area: Rect = { x: 0, y: 0, width: 0, height: 0 };
  private beat = -1;
  /** Drawing elements this layer moved, so it can put them back. */
  private moved = new Set<HTMLElement | SVGElement>();
  private backed = new Set<HTMLElement | SVGElement>();
  private lit = new Set<HTMLElement>();
  private counted: Counted[] = [];
  private countedFor: string | null = null;
  // The overlay's parts.
  private halos: SVGRectElement[] = [];
  private sparks: SVGRectElement[] = [];
  private veil: { rect: SVGRectElement; holes: SVGRectElement[]; key: string } | null = null;
  private comet: { glow: SVGPathElement; core: SVGPathElement; head: SVGCircleElement; grad: SVGLinearGradientElement; track: Track | null; key: string } | null = null;
  private trace: { g: SVGGElement; path: SVGPathElement; ring: SVGCircleElement; dot: SVGCircleElement; grad: SVGLinearGradientElement; key: string; track: Track | null; point: Pt } | null = null;
  private callout: { g: SVGGElement; leader: SVGPathElement; chip: SVGGElement; rect: SVGRectElement; text: SVGTextElement; key: string; from: Pt; dir: Pt; length: number } | null = null;
  private compareChip: { g: SVGGElement; rect: SVGRectElement; text: SVGTextElement; key: string; at: Pt; shift: Map<string, Pt> } | null = null;
  private ghost: { g: SVGGElement; rect: SVGRectElement; key: string } | null = null;

  constructor(
    private readonly root: Element,
    private readonly box: HTMLElement,
    private readonly svg: SVGSVGElement,
    private readonly options: MotionLayerOptions,
  ) {
    this.build();
    this.measure();
  }

  private build(): void {
    const svg = this.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const defs = svgEl("defs", {}, svg);
    const grad = svgEl("linearGradient", { id: `${this.id}-grad`, x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    LOGO_GRADIENT.forEach((c, i) => svgEl("stop", { offset: i / 2, "stop-color": c }, grad));
    const gradient = (name: string) => {
      const g = svgEl("linearGradient", { id: `${this.id}-${name}`, gradientUnits: "userSpaceOnUse", x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
      LOGO_GRADIENT.forEach((c, i) => svgEl("stop", { offset: i / 2, "stop-color": c }, g));
      return g;
    };
    // The veil over the rest of a figure, with the part being said cut out of it (a mask).
    const mask = svgEl("mask", { id: `${this.id}-spot`, maskUnits: "userSpaceOnUse", x: -4000, y: -4000, width: 12000, height: 12000 }, defs);
    svgEl("rect", { x: -4000, y: -4000, width: 12000, height: 12000, fill: "#fff" }, mask);
    this.veil = {
      rect: svgEl("rect", { class: "tjm-veil", fill: "#14161c", opacity: 0, rx: 6, mask: `url(#${this.id}-spot)` }, svg),
      holes: [0, 1].map(() => svgEl("rect", { fill: "#000", rx: 8, width: 0, height: 0 }, mask)),
      key: "",
    };
    const halos = svgEl("g", { class: "tjm-halos" }, svg);
    this.halos = Array.from({ length: MAX_HALOS }, () =>
      svgEl("rect", { class: "tjm-halo", fill: "none", stroke: `url(#${this.id}-grad)`, "stroke-width": 2, rx: 10, opacity: 0 }, halos),
    );
    // A spark circling each halo while the line is held.
    this.sparks = Array.from({ length: MAX_HALOS }, () => {
      const el = svgEl("rect", { class: "tjm-spark", fill: "none", stroke: "#ffffff", "stroke-width": 2.6, "stroke-linecap": "round", rx: 10, opacity: 0 }, halos);
      el.style.filter = "drop-shadow(0 0 3px #ffffff) drop-shadow(0 0 8px rgba(224, 64, 200, 0.9))";
      return el;
    });
    // A ghost (transform), under the moving parts.
    const ghostG = svgEl("g", { class: "tjm-ghost", opacity: 0 }, svg);
    this.ghost = { g: ghostG, rect: svgEl("rect", { rx: 9, "vector-effect": "non-scaling-stroke", "stroke-width": 2, stroke: `url(#${this.id}-grad)` }, ghostG), key: "" };
    // The trace.
    const traceGrad = gradient("trace");
    const traceG = svgEl("g", { class: "tjm-trace", opacity: 0 }, svg);
    this.trace = {
      g: traceG,
      grad: traceGrad,
      path: svgEl("path", { fill: "none", stroke: `url(#${this.id}-trace)`, "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" }, traceG),
      ring: svgEl("circle", { r: 7, fill: "none", stroke: LOGO_GRADIENT[2], "stroke-width": 2, opacity: 0 }, traceG),
      dot: svgEl("circle", { r: 4.5, fill: "#ffffff", stroke: LOGO_GRADIENT[2], "stroke-width": 2, opacity: 0, class: "tjm-dot" }, traceG),
      key: "",
      track: null,
      point: { x: 0, y: 0 },
    };
    // The comet: a wide soft glow under a bright core, and a head.
    const cometGrad = gradient("comet");
    const cometAttrs = { fill: "none", stroke: `url(#${this.id}-comet)`, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0 };
    this.comet = {
      grad: cometGrad,
      glow: svgEl("path", { ...cometAttrs, "stroke-width": 9, class: "tjm-comet-glow" }, svg),
      core: svgEl("path", { ...cometAttrs, "stroke-width": 3.2, class: "tjm-comet" }, svg),
      head: svgEl("circle", { r: 4.2, fill: "#ffffff", opacity: 0, class: "tjm-head" }, svg),
      track: null,
      key: "",
    };
    // A callout: its leader, then its chip.
    const callG = svgEl("g", { class: "tjm-callout", opacity: 0 }, svg);
    const leader = svgEl("path", { fill: "none", "stroke-width": 1.8, "stroke-linecap": "round" }, callG);
    const chip = svgEl("g", {}, callG);
    this.callout = {
      g: callG,
      leader,
      chip,
      rect: svgEl("rect", { rx: 7, "stroke-width": 1.4 }, chip),
      text: svgEl("text", { class: "tjm-text", "dominant-baseline": "middle" }, chip),
      key: "",
      from: { x: 0, y: 0 },
      dir: { x: 1, y: 0 },
      length: 0,
    };
    const cmpG = svgEl("g", { class: "tjm-compare", opacity: 0 }, svg);
    this.compareChip = {
      g: cmpG,
      rect: svgEl("rect", { rx: 8, fill: "#24262e", stroke: `url(#${this.id}-grad)`, "stroke-width": 1.6 }, cmpG),
      text: svgEl("text", { class: "tjm-text", "dominant-baseline": "middle", "text-anchor": "middle", fill: "#ffffff" }, cmpG),
      key: "",
      at: { x: 0, y: 0 },
      shift: new Map(),
    };
  }

  /** Where everything is (the overlay's own px). Call after the drawing changes. */
  measure(): void {
    const boxRect = this.box.getBoundingClientRect();
    const zoom = boxRect.width / (this.box.offsetWidth || boxRect.width || 1) || 1;
    const rootRect = this.root.getBoundingClientRect();
    const local = (r: DOMRect | { left: number; top: number; width: number; height: number }): Rect => ({
      x: (r.left - boxRect.left) / zoom,
      y: (r.top - boxRect.top) / zoom,
      width: r.width / zoom,
      height: r.height / zoom,
    });
    this.area = rootRect.width > 0 ? local(rootRect) : { x: 0, y: 0, width: this.box.offsetWidth, height: this.box.offsetHeight };
    // A card that scrolls sideways shows only part of a wide drawing: keep to what is in view.
    const scroller = this.box.closest(".tjb-body");
    if (scroller) {
      const view = local(scroller.getBoundingClientRect());
      const x1 = Math.max(this.area.x, view.x);
      const x2 = Math.min(this.area.x + this.area.width, view.x + view.width);
      if (x2 - x1 > 80) this.area = { ...this.area, x: x1, width: x2 - x1 };
    }
    // Measured at rest: what this layer moved goes back first (the next frame moves it again).
    for (const el of this.moved) setStyle(el, "transform", null);
    for (const el of this.lit) setStyle(el, "transform", null);

    const byId = new Map<string, Element[]>();
    this.root.querySelectorAll("[data-element-id]").forEach((el) => {
      const id = el.getAttribute("data-element-id")!;
      byId.set(id, [...(byId.get(id) ?? []), el]);
    });
    const latex = this.root.querySelector(".tujie-latex");
    this.targets = new Map();
    for (const [id, hosts] of byId) {
      const rects = hosts.map((h) => local(h.getBoundingClientRect())).filter((r) => r.width > 0 || r.height > 0);
      if (rects.length === 0) continue;
      const style = (hosts[0] as HTMLElement | SVGElement).style;
      const symbolText = this.options.symbols?.get(id);
      let symbol: Target["symbol"] = null;
      if (symbolText && latex) {
        const found = Array.from(latex.querySelectorAll<HTMLElement>(".mord")).find(
          (el) => el.children.length === 0 && el.textContent?.trim() === symbolText,
        );
        if (found) symbol = { el: found, rect: local(found.getBoundingClientRect()) };
      }
      this.targets.set(id, {
        hosts,
        rect: clusters(rects)[0]!,
        parts: clusters(rects),
        symbol,
        mark: style.getPropertyValue("--chip-mark") || LOGO_GRADIENT[1],
        bg: style.getPropertyValue("--chip-bg") || "#2A4A7A",
        ink: style.getPropertyValue("--chip-ink") || "#F2F3F5",
        fig: this.options.stage ? this.figureParts(hosts[0]!, boxRect, zoom, local) : null,
      });
    }

    this.edges = new Map();
    this.root.querySelectorAll("[data-edge-from]").forEach((host) => {
      const shape = Array.from(host.children).find((c) => c.tagName === "line" || c.tagName === "path") as SVGGeometryElement | undefined;
      if (!shape) return;
      const points = this.pointsOf(shape, boxRect, zoom);
      if (points.length >= 2) this.edges.set(`${host.getAttribute("data-edge-from")}->${host.getAttribute("data-edge-to")}`, trackOf(points));
    });
    // Parts built for a beat are rebuilt for the new geometry.
    if (this.comet) this.comet.key = "";
    if (this.trace) this.trace.key = "";
    if (this.callout) this.callout.key = "";
    if (this.compareChip) this.compareChip.key = "";
    if (this.ghost) this.ghost.key = "";
    if (this.veil) this.veil.key = "";
  }

  /** A figure tour's callout group: its part's outline, its note, the arrow from one to the other. */
  private figureParts(host: Element, boxRect: DOMRect, zoom: number, local: (r: DOMRect) => Rect): FigureParts | null {
    if (!(host instanceof SVGGElement)) return null;
    const kids = Array.from(host.children);
    const sized = (el: Element | undefined) => {
      if (!el) return null;
      const r = local(el.getBoundingClientRect());
      return r.width > 2 && r.height > 2 ? r : null;
    };
    const box = sized(kids.find((el) => el.tagName === "rect" && !el.hasAttribute("data-paper")));
    const note = sized(kids.find((el) => el.tagName === "rect" && el.hasAttribute("data-paper")) ?? kids.find((el) => el.tagName === "text"));
    const path = kids.find((el) => el.tagName === "path") as SVGGeometryElement | undefined;
    const points = path ? this.pointsOf(path, boxRect, zoom) : [];
    const arrow = points.length >= 2 ? trackOf(points) : null;
    if (!box && !note) return null;
    return { box, note, arrow: arrow && arrow.total > 12 ? arrow : null };
  }

  /** A line or path of the drawing as points in the overlay's px. */
  private pointsOf(shape: SVGGeometryElement, boxRect: DOMRect, zoom: number, samples = 28): Pt[] {
    const owner = shape.ownerSVGElement;
    if (!owner) return [];
    const ownerRect = owner.getBoundingClientRect();
    const userWidth = owner.width.baseVal.value || ownerRect.width / zoom;
    const k = ownerRect.width / (userWidth || 1);
    const map = (x: number, y: number): Pt => ({ x: (ownerRect.left + x * k - boxRect.left) / zoom, y: (ownerRect.top + y * k - boxRect.top) / zoom });
    if (shape.tagName === "line") {
      const line = shape as SVGLineElement;
      return [map(line.x1.baseVal.value, line.y1.baseVal.value), map(line.x2.baseVal.value, line.y2.baseVal.value)];
    }
    let total = 0;
    try {
      total = shape.getTotalLength();
    } catch {
      return [];
    }
    const pts: Pt[] = [];
    for (let i = 0; i <= samples; i += 1) {
      const p = shape.getPointAtLength((total * i) / samples);
      pts.push(map(p.x, p.y));
    }
    return pts;
  }

  /** Where a target is pointed at: its symbol in the formula, else its own box. */
  private anchorOf(id: string): Rect | null {
    const target = this.targets.get(id);
    if (!target) return null;
    return target.symbol?.rect ?? target.rect;
  }

  /** The opacity each drawing element gets this frame (DrawLayer applies it), or null at rest. */
  dimmer(frame: MotionFrame | null): ((id: string, host: Element, edge: boolean) => number) | null {
    if (!frame || frame.rest >= 0.999) return null;
    const keep = new Set(frame.targets.keys());
    const ids = [...frame.targets.keys()];
    const keepEdges = new Set<string>();
    if (frame.action === "flow" && ids.length >= 2) {
      keepEdges.add(`${ids[0]}->${ids[1]}`);
      keepEdges.add(`${ids[1]}->${ids[0]}`);
    }
    const hosts = ids.flatMap((id) => this.targets.get(id)?.hosts ?? []);
    const rest = Math.max(frame.rest, this.options.restFloor ?? 0);
    return (id, host, edge) => {
      if (edge) return keepEdges.has(id) ? 1 : rest;
      if (keep.has(id)) return 1;
      return hosts.some((h) => h !== host && h.contains(host)) ? 1 : rest;
    };
  }

  /** Plays one frame (null: everything at rest). */
  apply(frame: MotionFrame | null): void {
    if (frame && frame.beat !== this.beat) {
      this.beat = frame.beat;
      this.measure();
    }
    if (!frame) this.beat = -1;
    // Compare first: it works out where its two targets slide to.
    this.applyCompare(frame);
    this.applyVeil(frame);
    this.applyTargets(frame);
    this.applyComet(frame);
    this.applyCallout(frame);
    this.applyCount(frame);
    this.applyTrace(frame);
    this.applyGhost(frame);
  }

  private applyTargets(frame: MotionFrame | null): void {
    const want = new Map<HTMLElement | SVGElement, string>();
    const lit = new Map<HTMLElement, string>();
    let halo = 0;
    const shift = this.compareChip?.shift;
    for (const [id, fx] of frame?.targets ?? []) {
      const target = this.targets.get(id);
      if (!target) continue;
      const move = frame?.compare && shift?.get(id);
      const together = frame?.compare?.together ?? 0;
      const dx = move ? move.x * together : 0;
      const dy = move ? move.y * together : 0;
      if (fx.scale !== 1 || dx !== 0 || dy !== 0) {
        const t = `translate(${r2(dx)}px, ${r2(dy)}px) scale(${fx.scale.toFixed(4)})`;
        for (const host of target.hosts) want.set(host as HTMLElement | SVGElement, t);
      }
      if (target.symbol && fx.glow > 0.01) {
        lit.set(target.symbol.el, `scale(${(1 + 0.18 * fx.glow).toFixed(3)})`);
        setStyle(target.symbol.el, "--chip-mark", target.mark);
      }
      // The halo: around the symbol in a formula (and, fainter, its row), else the element.
      // On a figure: around the part on the figure, and (fainter) its note.
      const fig = target.fig;
      const rings: { rect: Rect; strength: number }[] = target.symbol
        ? [{ rect: target.symbol.rect, strength: 1 }, { rect: target.rect, strength: 0.45 }]
        : fig
          ? [...(fig.box ? [{ rect: fig.box, strength: 1 }] : []), ...(fig.note ? [{ rect: fig.note, strength: fig.box ? 0.6 : 1 }] : [])]
          : target.parts.map((rect) => ({ rect, strength: 1 }));
      for (const ring of rings) {
        const el = this.halos[halo];
        if (!el || fx.glow <= 0.01) continue;
        halo += 1;
        const r = grown(ring.rect, 5);
        const cx = r.x + r.width / 2 + dx;
        const cy = r.y + r.height / 2 + dy;
        setAttr(el, "x", String(r2(r.x)));
        setAttr(el, "y", String(r2(r.y)));
        setAttr(el, "width", String(r2(r.width)));
        setAttr(el, "height", String(r2(r.height)));
        setAttr(el, "opacity", (fx.glow * ring.strength).toFixed(3));
        const transform = `translate(${r2(cx)} ${r2(cy)}) scale(${fx.scale.toFixed(4)}) translate(${r2(-r.x - r.width / 2)} ${r2(-r.y - r.height / 2)})`;
        setAttr(el, "transform", transform);
        // The spark: a short bright dash going round the halo, as long as the line is held.
        const spark = this.sparks[halo - 1];
        const hold = frame?.hold;
        if (spark && hold && ring.strength >= 0.99) {
          const perimeter = 2 * (r.width + r.height);
          const dash = Math.min(70, Math.max(18, perimeter * 0.14));
          setAttr(spark, "x", String(r2(r.x)));
          setAttr(spark, "y", String(r2(r.y)));
          setAttr(spark, "width", String(r2(r.width)));
          setAttr(spark, "height", String(r2(r.height)));
          setAttr(spark, "transform", transform);
          setAttr(spark, "stroke-dasharray", `${r2(dash)} ${r2(Math.max(1, perimeter - dash))}`);
          setAttr(spark, "stroke-dashoffset", String(r2(-hold.phase * perimeter)));
          setAttr(spark, "opacity", (hold.opacity * Math.min(1, fx.glow * 1.2)).toFixed(3));
        } else if (spark) setAttr(spark, "opacity", "0");
      }
    }
    for (let i = halo; i < this.halos.length; i += 1) {
      setAttr(this.halos[i]!, "opacity", "0");
      if (this.sparks[i]) setAttr(this.sparks[i]!, "opacity", "0");
    }
    for (const [el, t] of want) {
      if (el instanceof SVGElement) {
        setStyle(el, "transform-box", "fill-box");
        setStyle(el, "transform-origin", "center");
      }
      setStyle(el, "transform", t);
      this.moved.add(el);
    }
    for (const el of this.moved) {
      if (want.has(el)) continue;
      setStyle(el, "transform", null);
      this.moved.delete(el);
    }
    for (const [el, t] of lit) {
      setStyle(el, "display", "inline-block");
      setStyle(el, "transform", t);
      if (!el.classList.contains("tjm-lit")) el.classList.add("tjm-lit");
      this.lit.add(el);
    }
    for (const el of this.lit) {
      if (lit.has(el)) continue;
      setStyle(el, "transform", null);
      el.classList.remove("tjm-lit");
      this.lit.delete(el);
    }
  }

  private trackBetween(from: string, to: string): Track | null {
    const direct = this.edges.get(`${from}->${to}`);
    if (direct) return direct;
    const back = this.edges.get(`${to}->${from}`);
    if (back) return trackOf([...back.points].reverse());
    // No connector: a gentle arc from one element's edge to the other's.
    const a = this.anchorOf(from);
    const b = this.anchorOf(to);
    if (!a || !b) return null;
    const ca = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    const cb = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const edgeOf = (r: Rect, c: Pt, toward: Pt): Pt => {
      const dx = toward.x - c.x;
      const dy = toward.y - c.y;
      const s = Math.min(r.width / 2 / Math.abs(dx || 1e-9), r.height / 2 / Math.abs(dy || 1e-9), 1);
      return { x: c.x + dx * s, y: c.y + dy * s };
    };
    const p0 = edgeOf(a, ca, cb);
    const p2 = edgeOf(b, cb, ca);
    const mid = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
    const len = Math.hypot(p2.x - p0.x, p2.y - p0.y) || 1;
    const bend = Math.min(40, len * 0.22);
    const ctrl = { x: mid.x + ((p2.y - p0.y) / len) * bend, y: mid.y - ((p2.x - p0.x) / len) * bend };
    const pts: Pt[] = [];
    for (let i = 0; i <= 20; i += 1) {
      const t = i / 20;
      pts.push({ x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * ctrl.x + t * t * p2.x, y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * ctrl.y + t * t * p2.y });
    }
    return trackOf(pts);
  }

  private applyComet(frame: MotionFrame | null): void {
    const c = this.comet;
    if (!c) return;
    let comet: { from: string; to: string; along: number; opacity: number; arrow?: Track } | null = frame?.comet ?? null;
    // On a figure, while the line is held: down the note's arrow to the part, again and again.
    if (!comet && frame?.hold && frame.hold.arrow !== null) {
      const id = this.primary(frame);
      const arrow = id ? this.targets.get(id)?.fig?.arrow : null;
      const p = frame.hold.arrow;
      if (id && arrow) comet = { from: `note:${id}`, to: id, along: p, opacity: frame.hold.opacity * Math.min(1, (1 - p) * 6, 0.35 + p * 4), arrow };
    }
    if (!comet) {
      setAttr(c.glow, "opacity", "0");
      setAttr(c.core, "opacity", "0");
      setAttr(c.head, "opacity", "0");
      return;
    }
    const key = `${comet.from}->${comet.to}`;
    if (c.key !== key) {
      c.key = key;
      c.track = comet.arrow ?? this.trackBetween(comet.from, comet.to);
      if (c.track) {
        const d = pathOf(c.track.points);
        setAttr(c.glow, "d", d);
        setAttr(c.core, "d", d);
        const a = c.track.points[0]!;
        const b = c.track.points[c.track.points.length - 1]!;
        setAttr(c.grad, "x1", String(r2(a.x)));
        setAttr(c.grad, "y1", String(r2(a.y)));
        setAttr(c.grad, "x2", String(r2(b.x === a.x && b.y === a.y ? a.x + 1 : b.x)));
        setAttr(c.grad, "y2", String(r2(b.y)));
      }
    }
    const track = c.track;
    if (!track || track.total <= 0) return;
    const tail = Math.min(84, Math.max(28, track.total * 0.5));
    const at = comet.along * track.total;
    for (const [path, length] of [
      [c.core, tail],
      [c.glow, tail * 0.8],
    ] as const) {
      setAttr(path, "stroke-dasharray", `${r2(length)} ${r2(track.total + length)}`);
      setAttr(path, "stroke-dashoffset", String(r2(length - at)));
      setAttr(path, "opacity", (comet.opacity * (path === c.glow ? 0.38 : 1)).toFixed(3));
    }
    const head = pointAlong(track, comet.along);
    setAttr(c.head, "transform", `translate(${r2(head.x)} ${r2(head.y)})`);
    setAttr(c.head, "opacity", comet.opacity.toFixed(3));
  }

  /** The target a frame is mostly about: where a flow lands, else the one glowing most. */
  private primary(frame: MotionFrame): string | null {
    if (frame.action === "flow" || frame.action === "transform") {
      const ids = [...frame.targets.keys()];
      return ids[ids.length - 1] ?? null;
    }
    let best: string | null = null;
    let glow = -1;
    for (const [id, fx] of frame.targets) {
      if (fx.glow > glow) {
        glow = fx.glow;
        best = id;
      }
    }
    return best;
  }

  /** On a real figure: the rest of it veiled a little, the part being said (and its note) cut out. */
  private applyVeil(frame: MotionFrame | null): void {
    const v = this.veil;
    const stage = this.options.stage;
    if (!v) return;
    const id = frame && stage && frame.spot > 0.01 ? this.primary(frame) : null;
    const fig = id ? this.targets.get(id)?.fig : null;
    if (!frame || !stage || !fig || !id) {
      setAttr(v.rect, "opacity", "0");
      return;
    }
    const key = `${id}@${stage.x},${stage.y},${stage.width},${stage.height}`;
    if (v.key !== key) {
      v.key = key;
      setAttr(v.rect, "x", String(r2(stage.x)));
      setAttr(v.rect, "y", String(r2(stage.y)));
      setAttr(v.rect, "width", String(r2(stage.width)));
      setAttr(v.rect, "height", String(r2(stage.height)));
      const holes = [fig.box ? grown(fig.box, 8) : null, fig.note ? grown(fig.note, 5) : null];
      v.holes.forEach((hole, i) => {
        const r = holes[i];
        setAttr(hole, "x", String(r2(r?.x ?? 0)));
        setAttr(hole, "y", String(r2(r?.y ?? 0)));
        setAttr(hole, "width", String(r2(r?.width ?? 0)));
        setAttr(hole, "height", String(r2(r?.height ?? 0)));
      });
    }
    setAttr(v.rect, "opacity", (VEIL_OPACITY * frame.spot).toFixed(3));
  }

  /** A chip's size and lines for `label` (its own px). */
  private chipOf(label: string, maxWidth: number): { lines: string[]; width: number; height: number } {
    const size = this.options.fontSize;
    const pad = { x: 9, y: 5 };
    const wide = (s: string) => textWidth(s, size) * 1.12;
    let lines = [label];
    if (wide(label) + pad.x * 2 > maxWidth) lines = wrapText(label, size, (maxWidth - pad.x * 2) / 1.12).slice(0, 2);
    const width = Math.min(maxWidth, Math.max(...lines.map(wide)) + pad.x * 2);
    return { lines, width, height: lines.length * size * 1.25 + pad.y * 2 };
  }

  private setChipText(text: SVGTextElement, lines: string[], x: number, top: number): void {
    const size = this.options.fontSize;
    const key = `${lines.join("\n")}@${r2(x)},${r2(top)}`;
    if (text.getAttribute("data-key") === key) return;
    text.setAttribute("data-key", key);
    while (text.firstChild) text.removeChild(text.firstChild);
    text.setAttribute("font-size", String(size));
    lines.forEach((line, i) => {
      const span = svgEl("tspan", { x: r2(x), y: r2(top + size * 1.25 * (i + 0.5)) }, text);
      span.textContent = line;
    });
  }

  private applyCallout(frame: MotionFrame | null): void {
    const c = this.callout;
    if (!c) return;
    const call = this.options.noCallouts ? undefined : frame?.callout;
    if (!call) {
      setAttr(c.g, "opacity", "0");
      return;
    }
    const target = this.targets.get(call.target);
    const anchor = this.anchorOf(call.target);
    if (!target || !anchor) return;
    const key = `${call.target}:${call.label}`;
    if (c.key !== key) {
      c.key = key;
      const X0 = Math.min(this.area.x, anchor.x);
      const Y0 = Math.min(this.area.y, anchor.y);
      const W = Math.max(this.area.x + this.area.width, anchor.x + anchor.width);
      const H = Math.max(this.area.y + this.area.height, anchor.y + anchor.height);
      const chip = this.chipOf(call.label, Math.max(120, Math.min(W - X0 - 8, 300)));
      const gap = 26;
      const formula = !!target.symbol;
      const sides = formula ? (["below", "above", "right", "left"] as const) : (["right", "left", "below", "above"] as const);
      const placeOf = (side: (typeof sides)[number]) => {
        const cx = anchor.x + anchor.width / 2;
        const cy = anchor.y + anchor.height / 2;
        if (side === "right") return { x: anchor.x + anchor.width + gap, y: cy - chip.height / 2, from: { x: anchor.x + anchor.width + 3, y: cy }, dir: { x: 1, y: 0 } };
        if (side === "left") return { x: anchor.x - gap - chip.width, y: cy - chip.height / 2, from: { x: anchor.x - 3, y: cy }, dir: { x: -1, y: 0 } };
        if (side === "below") return { x: cx - chip.width / 2, y: anchor.y + anchor.height + gap * 0.8, from: { x: cx, y: anchor.y + anchor.height + 3 }, dir: { x: 0, y: 1 } };
        return { x: cx - chip.width / 2, y: anchor.y - gap * 0.8 - chip.height, from: { x: cx, y: anchor.y - 3 }, dir: { x: 0, y: -1 } };
      };
      // Above or below, the chip may shift sideways to stay in view; beside, it must fit as is.
      const fits = (p: { x: number; y: number; dir: Pt }) =>
        p.y >= Y0 + 2 &&
        p.y + chip.height <= H - 2 &&
        (p.dir.y !== 0 ? chip.width <= W - X0 - 4 : p.x >= X0 + 2 && p.x + chip.width <= W - 2);
      const chosen = sides.map(placeOf).find(fits) ?? placeOf(sides[0]);
      const x = Math.max(X0 + 2, Math.min(chosen.x, W - chip.width - 2));
      const y = Math.max(Y0 + 2, Math.min(chosen.y, H - chip.height - 2));
      // The leader runs from the element to the chip's nearest edge.
      const to = {
        x: Math.max(x, Math.min(chosen.from.x + chosen.dir.x * gap, x + chip.width)),
        y: Math.max(y, Math.min(chosen.from.y + chosen.dir.y * gap, y + chip.height)),
      };
      c.from = chosen.from;
      c.dir = chosen.dir;
      setAttr(c.leader, "d", `M${r2(chosen.from.x)} ${r2(chosen.from.y)} L${r2(to.x)} ${r2(to.y)}`);
      c.length = Math.hypot(to.x - chosen.from.x, to.y - chosen.from.y);
      setAttr(c.leader, "stroke", target.mark);
      setAttr(c.leader, "stroke-dasharray", `${r2(c.length)} ${r2(c.length + 2)}`);
      setAttr(c.rect, "x", String(r2(x)));
      setAttr(c.rect, "y", String(r2(y)));
      setAttr(c.rect, "width", String(r2(chip.width)));
      setAttr(c.rect, "height", String(r2(chip.height)));
      setAttr(c.rect, "fill", target.bg);
      setAttr(c.rect, "stroke", target.mark);
      setAttr(c.text, "fill", target.ink);
      this.setChipText(c.text, chip.lines, x + 9, y + 5);
    }
    setAttr(c.g, "opacity", call.reveal > 0 || call.leader > 0 ? "1" : "0");
    setAttr(c.leader, "stroke-dashoffset", String(r2(c.length * (1 - call.leader))));
    setAttr(c.leader, "opacity", (call.reveal > 0 ? Math.max(call.reveal, 0.001) : call.leader).toFixed(3));
    // The chip slides out from the element along the leader.
    const back = (1 - call.slide) * 14;
    setAttr(c.chip, "transform", `translate(${r2(-c.dir.x * back)} ${r2(-c.dir.y * back)})`);
    setAttr(c.chip, "opacity", call.reveal.toFixed(3));
  }

  private applyCompare(frame: MotionFrame | null): void {
    const c = this.compareChip;
    if (!c) return;
    const cmp = frame?.compare;
    if (!cmp) {
      setAttr(c.g, "opacity", "0");
      if (c.key) {
        c.key = "";
        c.shift = new Map();
      }
      this.unback();
      return;
    }
    const key = `${cmp.a}|${cmp.b}|${cmp.label ?? ""}`;
    const A = this.targets.get(cmp.a);
    const B = this.targets.get(cmp.b);
    if (!A || !B) return;
    if (c.key !== key) {
      c.key = key;
      const [left, right] = A.rect.x <= B.rect.x ? [A, B] : [B, A];
      const X0 = this.area.x;
      const W = this.area.width;
      const chip = cmp.label ? this.chipOf(cmp.label, Math.max(100, W - 8)) : null;
      let gap = chip ? chip.width + 24 : 22;
      let below = false;
      if (left.rect.width + right.rect.width + gap > W - 4) {
        gap = Math.max(14, W - 4 - left.rect.width - right.rect.width);
        below = !!chip;
      }
      const total = left.rect.width + gap + right.rect.width;
      const centre = (left.rect.x + left.rect.width / 2 + right.rect.x + right.rect.width / 2) / 2;
      const x0 = Math.max(X0 + 2, Math.min(centre - total / 2, X0 + W - total - 2));
      const cy = (left.rect.y + left.rect.height / 2 + right.rect.y + right.rect.height / 2) / 2;
      const shift = new Map<string, Pt>();
      const leftId = left === A ? cmp.a : cmp.b;
      const rightId = left === A ? cmp.b : cmp.a;
      shift.set(leftId, { x: x0 - left.rect.x, y: cy - (left.rect.y + left.rect.height / 2) });
      shift.set(rightId, { x: x0 + left.rect.width + gap - right.rect.x, y: cy - (right.rect.y + right.rect.height / 2) });
      c.shift = shift;
      if (chip && cmp.label) {
        const h = Math.max(left.rect.height, right.rect.height);
        c.at = below ? { x: x0 + total / 2, y: cy + h / 2 + 10 + chip.height / 2 } : { x: x0 + left.rect.width + gap / 2, y: cy };
        setAttr(c.rect, "x", String(r2(c.at.x - chip.width / 2)));
        setAttr(c.rect, "y", String(r2(c.at.y - chip.height / 2)));
        setAttr(c.rect, "width", String(r2(chip.width)));
        setAttr(c.rect, "height", String(r2(chip.height)));
        this.setChipText(c.text, chip.lines, c.at.x, c.at.y - chip.height / 2 + 5);
        c.text.querySelectorAll("tspan").forEach((s) => s.setAttribute("x", String(r2(c.at.x))));
      }
    }
    // The two slide on a backing in their own colour, so they read over what they pass.
    for (const [id, t] of [
      [cmp.a, A],
      [cmp.b, B],
    ] as const) {
      void id;
      for (const host of t.hosts) this.back(host as HTMLElement | SVGElement, cmp.together > 0.01 || cmp.reveal > 0.01);
    }
    setAttr(c.g, "opacity", cmp.label ? cmp.reveal.toFixed(3) : "0");
    setAttr(c.g, "transform", `translate(0 ${r2((1 - cmp.reveal) * 6)})`);
  }

  private back(host: HTMLElement | SVGElement, on: boolean): void {
    if (!on) {
      if (this.backed.has(host)) this.unbackOne(host);
      return;
    }
    if (this.backed.has(host)) return;
    this.backed.add(host);
    if (host instanceof SVGElement) {
      const rect = host.querySelector<SVGRectElement>("rect:not([data-paper])");
      if (rect) setStyle(rect, "fill", "var(--chip-bg)");
    } else {
      setStyle(host, "background-color", "var(--chip-bg)", true);
      setStyle(host, "border-radius", "6px");
    }
  }

  private unbackOne(host: HTMLElement | SVGElement): void {
    this.backed.delete(host);
    if (host instanceof SVGElement) {
      const rect = host.querySelector<SVGRectElement>("rect:not([data-paper])");
      if (rect) setStyle(rect, "fill", null);
    } else {
      setStyle(host, "background-color", null);
      setStyle(host, "border-radius", null);
    }
  }

  private unback(): void {
    for (const host of [...this.backed]) this.unbackOne(host);
  }

  private applyCount(frame: MotionFrame | null): void {
    const count = frame?.count;
    const id = count && count.p < 1 ? count.target : null;
    if (this.countedFor !== id) {
      this.restoreCount();
      this.countedFor = id;
      if (id) this.counted = this.findNumbers(id);
    }
    if (!count || !id) return;
    for (const c of this.counted) {
      if (!c.node.isConnected) continue;
      const v = c.value * count.p;
      let s = v.toFixed(c.decimals);
      if (c.grouped) s = Number(s).toLocaleString("en-US", { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
      const text = `${c.prefix}${s}${c.suffix}`;
      if (c.node.data !== text) c.node.data = text;
    }
  }

  private findNumbers(id: string): Counted[] {
    const target = this.targets.get(id);
    if (!target) return [];
    const out: Counted[] = [];
    for (const host of target.hosts) {
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        // Not an inner element's numbers, and not a slider's own reading of itself.
        const match = NUMBER.exec(node.data);
        if (!match) continue;
        const raw = match[0];
        const value = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(value) || value === 0) continue;
        out.push({
          node,
          original: node.data,
          prefix: node.data.slice(0, match.index),
          suffix: node.data.slice(match.index + raw.length),
          value,
          decimals: raw.includes(".") ? raw.split(".")[1]!.length : 0,
          grouped: raw.includes(","),
        });
        if (out.length >= 3) return out;
      }
    }
    return out;
  }

  private restoreCount(): void {
    for (const c of this.counted) if (c.node.isConnected && c.node.data !== c.original) c.node.data = c.original;
    this.counted = [];
  }

  private applyTrace(frame: MotionFrame | null): void {
    const tr = this.trace;
    if (!tr) return;
    const trace = frame?.trace;
    if (!trace) {
      setAttr(tr.g, "opacity", "0");
      return;
    }
    if (tr.key !== trace.target) {
      tr.key = trace.target;
      const found = this.traceShape(trace.target);
      tr.track = found?.track ?? null;
      tr.point = found?.point ?? { x: 0, y: 0 };
      if (tr.track) {
        setAttr(tr.path, "d", pathOf(tr.track.points));
        setAttr(tr.path, "stroke-dasharray", `${r2(tr.track.total)} ${r2(tr.track.total + 2)}`);
        const xs = tr.track.points.map((p) => p.x);
        const ys = tr.track.points.map((p) => p.y);
        setAttr(tr.grad, "x1", String(r2(Math.min(...xs))));
        setAttr(tr.grad, "x2", String(r2(Math.max(...xs) + 1)));
        setAttr(tr.grad, "y1", String(r2(Math.min(...ys))));
        setAttr(tr.grad, "y2", String(r2(Math.min(...ys))));
        setAttr(tr.dot, "cx", String(r2(tr.point.x)));
        setAttr(tr.dot, "cy", String(r2(tr.point.y)));
        setAttr(tr.ring, "cx", "0");
        setAttr(tr.ring, "cy", "0");
      }
    }
    if (!tr.track) return;
    setAttr(tr.g, "opacity", trace.opacity.toFixed(3));
    setAttr(tr.path, "stroke-dashoffset", String(r2(tr.track.total * (1 - trace.draw))));
    setAttr(tr.dot, "opacity", trace.dot.toFixed(3));
    if (trace.pulse === null) setAttr(tr.ring, "opacity", "0");
    else {
      setAttr(tr.ring, "opacity", ((1 - trace.pulse) * 0.9).toFixed(3));
      setAttr(tr.ring, "transform", `translate(${r2(tr.point.x)} ${r2(tr.point.y)}) scale(${(1 + trace.pulse * 2.2).toFixed(3)})`);
    }
  }

  /**
   * What a trace draws for `id`, and its key point: a figure part's box (the key point where its
   * note's arrow lands), else the element's longest curve (its knee), else a chart line in the
   * drawing that belongs to no element, else the element's own outline.
   */
  /** What a frame is about, to be kept in view on a card that scrolls. */
  inView(frame: MotionFrame): Element[] {
    if (frame.trace) {
      const found = this.traceShape(frame.trace.target);
      if (found) return [found.el];
    }
    return [...frame.targets.keys()].flatMap((id) => this.targets.get(id)?.hosts ?? []);
  }

  private traceShape(id: string): { track: Track; point: Pt; el: Element } | null {
    const target = this.targets.get(id);
    if (!target) return null;
    const boxRect = this.box.getBoundingClientRect();
    const zoom = boxRect.width / (this.box.offsetWidth || boxRect.width || 1) || 1;
    const host = target.hosts[0]!;
    const local = (r: DOMRect): Rect => ({ x: (r.left - boxRect.left) / zoom, y: (r.top - boxRect.top) / zoom, width: r.width / zoom, height: r.height / zoom });
    const part = Array.from(host.querySelectorAll<SVGRectElement>("rect:not([data-paper])"))
      .map((el) => ({ el, r: local(el.getBoundingClientRect()) }))
      .find(({ r }) => r.width > 40 && r.height > 24);
    const paths = Array.from(host.querySelectorAll<SVGGeometryElement>("path, polyline")).filter((p) => !p.closest("marker, defs"));
    if (part) {
      const arrow = paths[0] ? this.pointsOf(paths[0], boxRect, zoom) : [];
      const point = arrow.length > 0 ? arrow[arrow.length - 1]! : { x: part.r.x + part.r.width / 2, y: part.r.y + part.r.height / 2 };
      return { track: trackOf(roundRectPoints(grown(part.r, 2), 7)), point, el: part.el };
    }
    const longest = (list: SVGGeometryElement[]) => {
      let best: { pts: Pt[]; len: number; el: Element } | null = null;
      for (const p of list) {
        const pts = this.pointsOf(p, boxRect, zoom, 64);
        const len = trackOf(pts).total;
        if (len > 60 && (!best || len > best.len)) best = { pts, len, el: p };
      }
      return best;
    };
    const own = longest(paths);
    if (own) return { track: trackOf(own.pts), point: kneeOf(own.pts), el: own.el };
    const loose = longest(
      Array.from(this.root.querySelectorAll<SVGGeometryElement>("path[fill='none'], polyline")).filter((p) => !p.closest("[data-element-id], [data-edge-from], marker, defs")),
    );
    if (loose) return { track: trackOf(loose.pts), point: kneeOf(loose.pts), el: loose.el };
    const r = grown(target.rect, 3);
    return { track: trackOf(roundRectPoints(r, 8)), point: { x: r.x + r.width, y: r.y + r.height / 2 }, el: host };
  }

  private applyGhost(frame: MotionFrame | null): void {
    const g = this.ghost;
    if (!g) return;
    const morph = frame?.morph;
    if (!morph) {
      setAttr(g.g, "opacity", "0");
      return;
    }
    const A = this.anchorOf(morph.from);
    const B = this.anchorOf(morph.to);
    const target = this.targets.get(morph.from);
    if (!A || !B || !target) return;
    const key = `${morph.from}->${morph.to}`;
    if (g.key !== key) {
      g.key = key;
      setAttr(g.rect, "x", String(r2(A.x)));
      setAttr(g.rect, "y", String(r2(A.y)));
      setAttr(g.rect, "width", String(r2(Math.max(1, A.width))));
      setAttr(g.rect, "height", String(r2(Math.max(1, A.height))));
      setAttr(g.rect, "fill", target.bg);
      setAttr(g.rect, "fill-opacity", "0.55");
    }
    // A's box carried and stretched onto B's (one transform), fading as it lands.
    const sx = lerp(1, B.width / Math.max(1, A.width), morph.p);
    const sy = lerp(1, B.height / Math.max(1, A.height), morph.p);
    const x = lerp(A.x, B.x, morph.p);
    const y = lerp(A.y, B.y, morph.p);
    setAttr(g.g, "opacity", morph.opacity.toFixed(3));
    setAttr(g.rect, "transform", `translate(${r2(x)} ${r2(y)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(${r2(-A.x)} ${r2(-A.y)})`);
  }

  /** Puts the drawing back as it was (the layer is going away). */
  destroy(): void {
    this.apply(null);
    this.restoreCount();
    this.unback();
    for (const el of this.lit) {
      setStyle(el, "transform", null);
      el.classList.remove("tjm-lit");
    }
    this.lit.clear();
  }
}
