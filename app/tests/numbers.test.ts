// The numbers race: a table's formulas worked out exactly for an example.
import { describe, expect, it } from "vitest";
import { evaluate, humanise, normalise, raceBars } from "@renderer/renderers/numbers";

const vars = { n: 1000, d: 512, k: 3, r: 32 };

describe("evaluate", () => {
  it("works out the Transformer table's complexities", () => {
    expect(evaluate("O(n²·d)", vars)).toBe(512_000_000);
    expect(evaluate("O(n · d^2)", vars)).toBe(262_144_000);
    expect(evaluate("k*n*d^2", vars)).toBe(786_432_000);
    expect(evaluate("r n d", vars)).toBe(16_384_000);
    expect(evaluate("O(1)", vars)).toBe(1);
    expect(evaluate("n/r", vars)).toBe(31.25);
    expect(evaluate("O(log_k(n))", vars)).toBeCloseTo(6.288, 3);
    expect(evaluate("log(n)", vars)).toBeCloseTo(9.966, 3);
    expect(evaluate("91.2", vars)).toBe(91.2);
    expect(evaluate("1,000", vars)).toBe(1000);
    expect(evaluate("2nd", vars)).toBe(1_024_000);
  });

  it("returns null for what it can't read, never a guess", () => {
    expect(evaluate("O(n · x)", vars)).toBeNull();
    expect(evaluate("n +", vars)).toBeNull();
    expect(evaluate("", vars)).toBeNull();
    expect(evaluate("fast", vars)).toBeNull();
    expect(evaluate("1/0", vars)).toBeNull();
  });

  it("takes the typography off", () => {
    expect(normalise("O(n² · d)")).toBe("n^2*d");
    expect(normalise("$O(\\log_{k}(n))$")).toBe("log_k(n)");
  });
});

describe("humanise and the bars", () => {
  it("says numbers as people say them", () => {
    expect(humanise(1, "en")).toBe("1");
    expect(humanise(1000, "en")).toBe("1,000");
    expect(humanise(262_144_000, "en")).toBe("262 million");
    expect(humanise(5_120_000, "en")).toBe("5.1 million");
    expect(humanise(512_000_000, "zh")).toBe("5.12亿");
    expect(humanise(31.25, "en")).toBe("31.3");
  });

  it("scales bars to the longest, and needs two numbers to race", () => {
    const bars = raceBars([{ label: "Self-Attention", expr: "1" }, { label: "Recurrent", expr: "n" }, { label: "?", expr: "zz" }], vars, "en")!;
    expect(bars.map((b) => [b.label, b.shown, b.share])).toEqual([
      ["Self-Attention", "1", 0.001],
      ["Recurrent", "1,000", 1],
    ]);
    expect(raceBars([{ label: "a", expr: "n" }], vars, "en")).toBeNull();
  });
});
