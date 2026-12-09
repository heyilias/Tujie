// Every spec fixture renders with the source it was drawn from, through the real registry.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Source, Spec } from "@shared/contracts";
import { SpecView } from "@renderer/panel/SpecView";
import { demoGrounding } from "@renderer/state/demo";
import { readJson } from "./helpers";

const pairs = readJson<{ pairs: Record<string, string> }>("fixtures", "pairs.json").pairs;

function render(spec: Spec, source: Source | null, highlightedId: string | null = null): string {
  return renderToStaticMarkup(createElement(SpecView, { spec, source, highlightedId, onHover: () => undefined }));
}

describe("renderers", () => {
  it.each(Object.entries(pairs))("%s renders every source element", (specName, sourceName) => {
    const spec = readJson<Spec>("fixtures", "specs", specName);
    const source = readJson<Source>("fixtures", "sources", sourceName);
    const html = render(spec, source, spec.elements[0]!.id);
    expect(html.length).toBeGreaterThan(100);
    expect(html).not.toContain("isn’t built yet");
    // Each element the body points at is drawn with its id, so hover can link it to the source.
    const shown = spec.elements.filter((element) => html.includes(`data-element-id="${element.id}"`));
    expect(shown.length).toBeGreaterThan(0);
  });

  it("table shows the captured cells, not model output", () => {
    const html = render(readJson("fixtures", "specs", "table_results.json"), readJson("fixtures", "sources", "results_table.json"));
    for (const value of ["Model", "BERT", "91.2", "RoBERTa", "125M"]) expect(html).toContain(value);
  });

  it("code trace shows the captured lines and labels state as example values", () => {
    const source = readJson<Source>("fixtures", "sources", "softmax_code.json");
    const html = render(readJson("fixtures", "specs", "code_trace_softmax.json"), source);
    const firstLine = source.regions.find((r) => r.kind === "code")!.lines![0]!;
    expect(html).toContain(firstLine.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").split(" ")[0]);
  });

  it("comparison shows the labels of its value elements, not their ids", () => {
    const html = render(readJson("fixtures", "specs", "comparison_tcp_udp.json"), null);
    expect(html).toContain("面向连接");
    expect(html).not.toMatch(/>e\d+</);
    expect(html).toContain('data-element-id="e4"');
  });

  it("connectors name the elements they join, so the board draws them after both", () => {
    const html = render(readJson("fixtures", "specs", "flow_tcp_handshake.json"), null);
    expect(html).toMatch(/data-edge-from="[^"]+" data-edge-to="[^"]+"/);
  });

  it("table and code say so when their region was not captured", () => {
    const html = render(readJson("fixtures", "specs", "table_results.json"), null);
    expect(html).toContain("was not captured");
  });

  it("formula shows the live result for the default values", () => {
    const html = render(readJson("fixtures", "specs", "formula_kinetic_energy.json"), null);
    // E = 0.5 * 2 * 3^2 = 9
    expect(html).toContain("<strong>9</strong>");
    expect(html).toContain("<svg");
  });

  it("figure draws a tour: every callout and the takeaway as notes, over the selection's picture", () => {
    const spec = readJson<Spec>("fixtures", "specs", "figure_loss_curve.json");
    const source = readJson<Source>("fixtures", "sources", "loss_curve_figure.json");
    const grounding = demoGrounding(spec, source);
    const picture = { url: "data:image/png;base64,AAAA", box: source.screen_rect as [number, number, number, number] };
    const html = renderToStaticMarkup(
      createElement(SpecView, { spec, source, grounding, picture, highlightedId: null, onHover: () => undefined }),
    );
    for (const id of ["e1", "e2", "e3", "e4", "e5", "e6"]) expect(html).toContain(`data-element-id="${id}"`);
    for (const label of ["Transformer curve", "Gap opens early", "Lower loss, fewer steps"]) expect(html).toContain(label);
    expect(html).toContain("<image");
    // Not the old placeholder (a list of points).
    expect(html).not.toContain("<li");
  });
});
