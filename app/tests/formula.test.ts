import { describe, expect, it } from "vitest";
import {
  UnsafeExpressionError,
  compileSafe,
  formatNumber,
  prettyExpression,
  samplePlot,
} from "@renderer/renderers/formula/safeExpression";

describe("formula expressions", () => {
  it("evaluates plain maths with the declared variables", () => {
    const fn = compileSafe("0.5 * m * v^2", ["m", "v"]);
    expect(fn({ m: 2, v: 3 })).toBe(9);
    expect(compileSafe("sqrt(x) + pi", ["x"])({ x: 4 })).toBeCloseTo(2 + Math.PI);
  });

  it.each([
    "import({}, {override: true})",
    "evaluate(\"1+1\")",
    "f(x) = x",
    "a = 1",
    "x.constructor",
    "createUnit(\"foo\")",
    "[1, 2]",
    "\"text\"",
    "y + 1",
    "x ? 1 : 2",
    "x == 1",
  ])("rejects %s", (expression) => {
    expect(() => compileSafe(expression, ["x"])).toThrow(UnsafeExpressionError);
  });

  it("rejects very long expressions", () => {
    expect(() => compileSafe("x+".repeat(150) + "x", ["x"])).toThrow(UnsafeExpressionError);
  });

  it("formats for display", () => {
    expect(prettyExpression("0.5 * m * v^2")).toBe("0.5 · m · v²");
    expect(formatNumber(9)).toBe("9");
    expect(formatNumber(0.00001)).toBe("1.00e-5");
    expect(formatNumber(Number.NaN)).toBe("—");
  });

  it("samples a plot and skips non-finite points", () => {
    const points = samplePlot(compileSafe("1 / x", ["x"]), {}, "x", 0, 1, 11);
    expect(points).toHaveLength(10);
    expect(points[0]!.x).toBeCloseTo(0.1);
  });
});

describe("functions the agent allows", () => {
  it("sums scalars and has the hyperbolic functions", () => {
    // Dec 11 eval: GPT-4.1 writes KL and cross-entropy as sum(...) of their terms.
    const kl = compileSafe("sum(p * log(p / q), (1 - p) * log((1 - p) / (1 - q)))", ["p", "q"]);
    expect(kl({ p: 0.5, q: 0.5 })).toBeCloseTo(0);
    expect(kl({ p: 0.9, q: 0.5 })).toBeCloseTo(0.9 * Math.log(1.8) + 0.1 * Math.log(0.2));
    expect(compileSafe("tanh(x) + sinh(x) - cosh(x)", ["x"])({ x: 0 })).toBeCloseTo(-1);
  });
});
