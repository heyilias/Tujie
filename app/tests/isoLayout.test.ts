import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FlowBody, Spec } from "@shared/contracts";
import { IsoFlow } from "@renderer/renderers/IsoFlow";
import { MIN_LABEL } from "@renderer/primitives/textFit";
import { ISO, blockFaces, isoLayout } from "@renderer/renderers/isoLayout";
import { readJson } from "./helpers";

const step = (id: string, label: string, term?: string) => ({ id, label, term });
const chain = (ids: string[]) => ids.slice(1).map((id, i) => ({ source: ids[i]!, target: id }));
const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe("the block scene's layout", () => {
  const three = [step("e1", "Embed the tokens"), step("e2", "Score every key"), step("e3", "Mix the values")];

  it("puts a short process on one row, a wire between each pair, in order", () => {
    const scene = isoLayout(three, chain(["e1", "e2", "e3"]), [], { width: 560, height: 400 });
    expect(new Set(scene.blocks.map((b) => b.row))).toEqual(new Set([0]));
    expect(scene.blocks.map((b) => b.id)).toEqual(["e1", "e2", "e3"]);
    expect(scene.blocks[0]!.cx).toBeLessThan(scene.blocks[1]!.cx);
    expect(scene.wires.map((w) => `${w.from}->${w.to}`)).toEqual(["e1->e2", "e2->e3"]);
    expect(scene.wires.every((w) => !w.loop)).toBe(true);
  });

  it("runs each wire from one block's side to the next block's side, along the floor", () => {
    const scene = isoLayout(three, chain(["e1", "e2", "e3"]), [], { width: 560, height: 400 });
    const [a, b] = scene.blocks;
    const p = numbers(scene.wires[0]!.d);
    const [sx, , , , , , ex] = p;
    expect(sx).toBeGreaterThan(a!.cx + ISO.w);
    expect(ex).toBeLessThan(b!.cx - ISO.w);
  });

  it("wraps a long process into rows inside the room, turning at the side", () => {
    const six = ["e1", "e2", "e3", "e4", "e5", "e6"].map((id) => step(id, `Stage ${id}`));
    const scene = isoLayout(six, chain(six.map((s) => s.id)), [], { width: 420, height: 600 });
    expect(Math.max(...scene.blocks.map((b) => b.row))).toBeGreaterThan(0);
    expect(scene.width).toBeLessThanOrEqual(420);
    const turn = scene.wires.find((w) => scene.blocks.find((b) => b.id === w.from)!.row !== scene.blocks.find((b) => b.id === w.to)!.row);
    expect(turn).toBeDefined();
  });

  it("never cuts a label or sets it below the minimum", () => {
    const long = [step("e1", "Forward pass: cache every layer's activations"), step("e2", "Loss vs. target", "loss"), step("e3", "Backward pass by the chain rule")];
    const scene = isoLayout(long, chain(["e1", "e2", "e3"]), [], { width: 480, height: 400 });
    for (const [i, block] of scene.blocks.entries()) {
      expect(block.label.fontSize).toBeGreaterThanOrEqual(MIN_LABEL);
      expect(block.label.lines.join(" ").replace(/\s+/g, " ")).toBe(long[i]!.label);
    }
    expect(scene.blocks[1]!.term?.lines[0]).toBe("loss");
  });

  it("draws a loop as an arc over the blocks, and makes room for it above", () => {
    const scene = isoLayout(three, chain(["e1", "e2", "e3"]), [{ source: "e3", target: "e1" }], { width: 560, height: 400 });
    const loop = scene.wires.find((w) => w.loop)!;
    expect(`${loop.from}->${loop.to}`).toBe("e3->e1");
    // Nothing is drawn above the scene's top.
    expect(Math.min(...numbers(loop.d).filter((_, i) => i % 2 === 1))).toBeGreaterThanOrEqual(0);
    expect(loop.labelAt.y).toBeGreaterThan(0);
  });

  it("trims the scene to what is drawn: the top block's lifted top is near the top", () => {
    const scene = isoLayout(three, chain(["e1", "e2", "e3"]), [], { width: 560, height: 400 });
    const top = Math.min(...scene.blocks.map((b) => b.cy - ISO.h - ISO.lift));
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(8);
    const lowest = Math.max(...scene.blocks.map((b) => b.labelY + (b.label.lines.length - 1) * b.lineHeight));
    expect(scene.height).toBeGreaterThan(lowest);
    expect(scene.height - lowest).toBeLessThan(30);
  });

  it("skips edges to steps that are not drawn", () => {
    const scene = isoLayout(three, [...chain(["e1", "e2", "e3"]), { source: "e3", target: "e9" }], [], { width: 560, height: 400 });
    expect(scene.wires).toHaveLength(2);
  });

  it("gives a block three faces meeting at its front corner", () => {
    const faces = blockFaces(100, 50);
    expect(faces.top).toBe(`100,${50 - ISO.h} ${100 + ISO.w},50 100,${50 + ISO.h} ${100 - ISO.w},50`);
    expect(faces.left).toContain(`100,${50 + ISO.h + ISO.d}`);
    expect(faces.right).toContain(`100,${50 + ISO.h + ISO.d}`);
  });
});

describe("the block scene", () => {
  const spec = readJson<Spec>("fixtures", "specs", "flow_tcp_handshake.json");
  const body = spec.body as FlowBody;
  const html = (still = false) => renderToStaticMarkup(createElement(IsoFlow, { spec, body, onHover: () => undefined, room: { width: 520, height: 400 }, still }));

  it("tags every step and wire the way the pen and the motion layer find them", () => {
    const out = html();
    for (const id of body.steps) expect(out).toContain(`data-element-id="${id}"`);
    for (const edge of body.edges) {
      // The wire's path comes first in its group: the motion layer runs the comet along it.
      expect(out).toMatch(new RegExp(`data-edge-from="${edge.source}" data-edge-to="${edge.target}"[^>]*><path`));
    }
  });

  it("shows each step's own label, and tokens only when motion is allowed", () => {
    const out = html();
    for (const id of body.steps) {
      const label = spec.elements.find((e) => e.id === id)!.label;
      for (const word of label.split(/\s+/)) expect(out).toContain(word.replace(/&/g, "&amp;").replace(/'/g, "&#x27;"));
    }
    expect(out).toContain("animateMotion");
    expect(html(true)).not.toContain("animateMotion");
  });
});
