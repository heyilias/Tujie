// The formula body's `expression` comes from a model, so it is never evaluated as-is.
// It is parsed, checked against a small allow-list (numbers, the declared variables, arithmetic,
// a few maths functions), and only then compiled. Anything else is rejected.
import { parse, type MathNode } from "mathjs";

const ALLOWED_FUNCTIONS = new Set([
  "sqrt", "exp", "log", "log10", "log2", "sin", "cos", "tan", "asin", "acos", "atan",
  "abs", "pow", "min", "max", "floor", "ceil", "round",
  // sum(a, b, c) of scalars is a + b + c; tanh, sinh, cosh as the agent allows them.
  "sum", "tanh", "sinh", "cosh",
]);
const ALLOWED_CONSTANTS = new Set(["pi", "e"]);
// mathjs names operators by function: `a * b` is "multiply", `-a` is "unaryMinus".
const ALLOWED_OPERATORS = new Set(["add", "subtract", "multiply", "divide", "pow", "unaryMinus", "unaryPlus"]);
const MAX_LENGTH = 200;

export type CompiledExpression = (scope: Record<string, number>) => number;

export class UnsafeExpressionError extends Error {}

function check(node: MathNode, symbols: ReadonlySet<string>): void {
  switch (node.type) {
    case "ConstantNode": {
      const value = (node as unknown as { value: unknown }).value;
      if (typeof value !== "number") throw new UnsafeExpressionError("only numeric constants are allowed");
      return;
    }
    case "SymbolNode": {
      const name = (node as unknown as { name: string }).name;
      if (!symbols.has(name) && !ALLOWED_CONSTANTS.has(name)) throw new UnsafeExpressionError(`unknown symbol "${name}"`);
      return;
    }
    case "ParenthesisNode":
      return check((node as unknown as { content: MathNode }).content, symbols);
    case "OperatorNode": {
      const op = node as unknown as { fn: string; args: MathNode[] };
      if (!ALLOWED_OPERATORS.has(op.fn)) throw new UnsafeExpressionError(`operator "${op.fn}" is not allowed`);
      op.args.forEach((arg) => check(arg, symbols));
      return;
    }
    case "FunctionNode": {
      const fn = node as unknown as { fn: MathNode; args: MathNode[] };
      const name = fn.fn.type === "SymbolNode" ? (fn.fn as unknown as { name: string }).name : "";
      if (!ALLOWED_FUNCTIONS.has(name)) throw new UnsafeExpressionError(`function "${name || "?"}" is not allowed`);
      fn.args.forEach((arg) => check(arg, symbols));
      return;
    }
    default:
      throw new UnsafeExpressionError(`"${node.type}" is not allowed`);
  }
}

/** Parses and checks `expression`; throws UnsafeExpressionError if it is anything but plain maths. */
export function compileSafe(expression: string, symbols: Iterable<string>): CompiledExpression {
  if (expression.length > MAX_LENGTH) throw new UnsafeExpressionError("expression is too long");
  let node: MathNode;
  try {
    node = parse(expression);
  } catch (error) {
    throw new UnsafeExpressionError(error instanceof Error ? error.message : "cannot parse");
  }
  check(node, new Set(symbols));
  const code = node.compile();
  return (scope) => {
    const value: unknown = code.evaluate({ ...scope });
    return typeof value === "number" ? value : Number.NaN;
  };
}

/** A readable form for display: `0.5 * m * v ^ 2` becomes `0.5 · m · v²`. */
export function prettyExpression(expression: string): string {
  const superscripts: Record<string, string> = { "2": "²", "3": "³", "4": "⁴" };
  return expression
    .replace(/\s*\^\s*([234])(?![\d.])/g, (_match, digit: string) => superscripts[digit] ?? `^${digit}`)
    .replace(/\s*\*\s*/g, " · ");
}

/** Samples y = f(x) across [min, max], keeping only finite points. */
export function samplePlot(
  fn: CompiledExpression,
  scope: Record<string, number>,
  x: string,
  min: number,
  max: number,
  points: number,
): { x: number; y: number }[] {
  const count = Math.max(2, Math.min(points, 400));
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const value = min + ((max - min) * i) / (count - 1);
    const y = fn({ ...scope, [x]: value });
    if (Number.isFinite(y)) out.push({ x: value, y });
  }
  return out;
}

/** Short number format for labels. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e6 || abs < 1e-3)) return value.toExponential(2);
  return Number(value.toFixed(abs >= 100 ? 1 : 3)).toString();
}
