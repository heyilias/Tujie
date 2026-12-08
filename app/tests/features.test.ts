// KaTeX formula display, demo replay and the glossary export: all pure, tested without Electron.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Source, Spec } from "@shared/contracts";
import en from "@renderer/i18n/en.json";
import zh from "@renderer/i18n/zh.json";
import { SpecView } from "@renderer/panel/SpecView";
import { glossaryFileName, glossaryMarkdown } from "@renderer/panel/glossaryMarkdown";
import { renderLatex } from "@renderer/renderers/formula/latex";
import { demoEvents, demoGrounding, findQuote } from "@renderer/state/demo";
import { initialPanelState, reducePanel } from "@renderer/state/panelState";
import { readJson } from "./helpers";

const pairs = readJson<{ pairs: Record<string, string> }>("fixtures", "pairs.json").pairs;
const load = (specName: string) => ({
  name: specName,
  spec: readJson<Spec>("fixtures", "specs", specName),
  source: readJson<Source>("fixtures", "sources", pairs[specName]!),
});

describe("formula LaTeX", () => {
  it("renders LaTeX with KaTeX", () => {
    const html = renderLatex("E = \\frac{1}{2} m v^2");
    expect(html).toContain("katex");
    expect(html).toContain("mfrac");
  });

  it("returns null for missing or broken LaTeX, so the plain expression is shown", () => {
    expect(renderLatex(null)).toBeNull();
    expect(renderLatex("  ")).toBeNull();
    expect(renderLatex("\\frac{1}{")).toBeNull();
  });

  it("does not let model LaTeX inject links", () => {
    // KaTeX keeps the source as text in the MathML annotation, but never makes a link of it.
    const html = renderLatex("\\href{javascript:alert(1)}{x}") ?? "";
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
  });

  it("the formula renderer uses KaTeX when the spec has latex, else the plain expression", () => {
    const { spec, source } = load("formula_kinetic_energy.json");
    const withLatex = renderToStaticMarkup(createElement(SpecView, { spec, source, highlightedId: null, onHover: () => undefined }));
    expect(withLatex).toContain("katex");
    const plainSpec = { ...spec, body: { ...(spec.body as object), latex: null } } as Spec;
    const plain = renderToStaticMarkup(createElement(SpecView, { spec: plainSpec, source, highlightedId: null, onHover: () => undefined }));
    expect(plain).not.toContain("katex");
    expect(plain).toMatch(/m/);
  });
});

describe("demo replay", () => {
  it("finds quotes ignoring case and whitespace runs", () => {
    expect(findQuote("Hello   big\nWorld", "big world")).toEqual([8, 17]);
    expect(findQuote("abc", "zzz")).toBeNull();
  });

  it.each(Object.keys(pairs))("%s replays to a finished drawing with grounded source elements", (name) => {
    const replay = load(name);
    const state = demoEvents(replay).reduce(reducePanel, reducePanel(initialPanelState, { event: "local_request_started" }));
    expect(state.status).toBe("done");
    expect(state.spec?.title).toBe(replay.spec.title);
    expect(state.source?.source_id).toBe(replay.source.source_id);
    expect(state.requestId).toMatch(/^demo-/);
    const sourceElements = replay.spec.elements.filter((e) => e.kind === "source");
    const grounded = demoGrounding(replay.spec, replay.source).filter((g) => g.ok);
    expect(grounded.length).toBe(sourceElements.length);
    for (const g of grounded) expect(g.boxes?.length).toBeGreaterThan(0);
  });

  it("table cells highlight their own cell box", () => {
    const { spec, source } = load("table_results.json");
    const cellElement = spec.elements.find((e) => e.anchor && "row" in e.anchor)!;
    const anchor = cellElement.anchor as { region: string; row: number; col: number };
    const cell = source.regions.find((r) => r.id === anchor.region)!.cells![anchor.row]![anchor.col]!;
    const g = demoGrounding(spec, source).find((r) => r.element_id === cellElement.id)!;
    expect(g.boxes).toEqual([cell.box ?? source.regions.find((r) => r.id === anchor.region)!.box]);
  });
});

describe("glossary export", () => {
  const date = new Date("2026-12-07T10:00:00Z");

  it("writes a sorted Markdown table with escaped pipes", () => {
    const md = glossaryMarkdown(
      [
        { en: "softmax", zh: "软最大" },
        { en: "Attention | weights", zh: "注意力权重" },
      ],
      { language: "en", title: "How attention works", documentHint: "paper.pdf - Acrobat", date },
    );
    expect(md).toContain("# TuJie glossary: How attention works");
    expect(md).toContain("- Document: paper.pdf - Acrobat");
    expect(md).toContain("- Date: 2026-12-07");
    expect(md).toContain("| English | 中文 |");
    expect(md.indexOf("Attention \\| weights")).toBeLessThan(md.indexOf("softmax"));
  });

  it("uses the UI language for headings and a safe file name", () => {
    const md = glossaryMarkdown([{ en: "key", zh: "键" }], { language: "zh", title: null, documentHint: null, date });
    expect(md.startsWith("# 图解术语表\n")).toBe(true);
    expect(glossaryFileName(date)).toBe("tujie-glossary-2026-12-07.md");
  });
});

describe("i18n", () => {
  it("en and zh have the same keys", () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
  });
});
