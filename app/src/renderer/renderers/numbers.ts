// The numbers race: a table cell written as a formula ("n^2*d", "O(k·n·d²)", "log_k(n)") worked
// out for an example (n = 1000, d = 512), so the card can show real numbers instead of symbols.
// The model gives the formula and the example; the arithmetic is done here, exactly.
// Pure: no DOM (tests/numbers.test.ts).
import type { Language } from "@shared/contracts";

type Vars = Readonly<Record<string, number>>;

const SUPERSCRIPT: Record<string, string> = { "²": "^2", "³": "^3", "⁴": "^4", "ⁿ": "^n" };

/** "O(n²·d)" → "n^2*d": big-O and typography taken off, products made explicit. */
export function normalise(expr: string): string {
  let s = expr.trim().replace(/[²³⁴ⁿ]/g, (c) => SUPERSCRIPT[c] ?? c);
  s = s.replace(/[·×⋅∙•]/g, "*").replace(/[−–]/g, "-").replace(/\\cdot|\\times/g, "*");
  s = s.replace(/\\log/g, "log").replace(/_\{(\w+)\}/g, "_$1").replace(/[{}]/g, (c) => (c === "{" ? "(" : ")")).replace(/\$/g, "");
  s = s.replace(/,(?=\d{3}\b)/g, ""); // "1,000"
  const big = /^\s*[OΘΩ]\s*\((.*)\)\s*$/.exec(s);
  if (big) s = big[1]!;
  return s.replace(/\s+/g, "");
}

/** The value of `expr` for `vars`; null when it can't be read or isn't a finite number. */
export function evaluate(expr: string, vars: Vars): number | null {
  const s = normalise(expr);
  let i = 0;
  const peek = () => s[i];
  const eat = (c: string) => (s[i] === c ? (i++, true) : false);

  function sum(): number {
    let v = product();
    for (;;) {
      if (eat("+")) v += product();
      else if (eat("-")) v -= product();
      else return v;
    }
  }
  function product(): number {
    let v = power();
    for (;;) {
      if (eat("*")) v *= power();
      else if (eat("/")) v /= power();
      // "2n", "n(d+1)", "k n": a factor straight after another multiplies it.
      else if (peek() !== undefined && /[A-Za-z0-9.(]/.test(peek()!)) v *= power();
      else return v;
    }
  }
  function power(): number {
    const base = unary();
    return eat("^") ? base ** power() : base;
  }
  function unary(): number {
    if (eat("-")) return -unary();
    if (eat("+")) return unary();
    return primary();
  }
  function primary(): number {
    if (eat("(")) {
      const v = sum();
      if (!eat(")")) throw new Error("missing )");
      return v;
    }
    const num = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i.exec(s.slice(i));
    if (num) {
      i += num[0].length;
      return Number(num[0]);
    }
    const name = /^[A-Za-z]+(?:_[A-Za-z0-9]+)?/.exec(s.slice(i));
    if (!name) throw new Error(`unexpected ${peek() ?? "end"}`);
    i += name[0].length;
    const id = name[0];
    const fn = /^(log|ln|lg|sqrt|exp)(?:_([A-Za-z0-9]+))?$/i.exec(id);
    if (fn && peek() === "(") {
      eat("(");
      const x = sum();
      if (!eat(")")) throw new Error("missing )");
      const kind = fn[1]!.toLowerCase();
      if (kind === "sqrt") return Math.sqrt(x);
      if (kind === "exp") return Math.exp(x);
      if (kind === "ln") return Math.log(x);
      const baseName = fn[2];
      const base = baseName === undefined ? 2 : /^\d+$/.test(baseName) ? Number(baseName) : (vars[baseName] ?? NaN);
      return kind === "lg" && baseName === undefined ? Math.log10(x) : Math.log(x) / Math.log(base);
    }
    if (id in vars) return vars[id]!;
    // Single letters run together ("nd" = n·d) when each is a symbol of the example.
    if ([...id].every((c) => c in vars)) return [...id].reduce((p, c) => p * vars[c]!, 1);
    throw new Error(`unknown symbol ${id}`);
  }

  try {
    if (!s) return null;
    const v = sum();
    return i === s.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

const trim = (v: number, digits: number) => String(Number(v.toFixed(digits)));

/** A number as people say it: "1", "9.97", "1,000", "262 million", "5.1 billion" (or 万 / 亿). */
export function humanise(v: number, language: Language): string {
  const a = Math.abs(v);
  if (language === "zh") {
    if (a >= 1e8) return `${trim(v / 1e8, a >= 1e10 ? 0 : 2)}亿`;
    if (a >= 1e4) return `${trim(v / 1e4, a >= 1e6 ? 0 : 1)}万`;
  } else {
    if (a >= 1e9) return `${trim(v / 1e9, a >= 1e11 ? 0 : 1)} billion`;
    if (a >= 1e6) return `${trim(v / 1e6, a >= 1e8 ? 0 : 1)} million`;
  }
  if (a >= 1000) return Math.round(v).toLocaleString("en-US");
  if (a >= 100) return String(Math.round(v));
  return trim(v, a >= 10 ? 1 : 2);
}

export interface RaceBar {
  label: string;
  value: number;
  shown: string;
  /** Its length, 0-1 of the longest bar. */
  share: number;
}

/** The bars of one column, worked out; null unless at least two rows have a number. */
export function raceBars(bars: readonly { label: string; expr: string }[], vars: Vars, language: Language): RaceBar[] | null {
  const worked = bars
    .map((b) => ({ label: b.label, value: evaluate(b.expr, vars) }))
    .filter((b): b is { label: string; value: number } => b.value !== null && b.value >= 0);
  if (worked.length < 2) return null;
  const top = Math.max(...worked.map((b) => b.value));
  if (top <= 0) return null;
  return worked.map((b) => ({ ...b, shown: humanise(b.value, language), share: b.value / top }));
}
