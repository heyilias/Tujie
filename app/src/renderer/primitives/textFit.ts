// Text that must fit a width without being cut: estimated, wrapped, then shrunk. Estimated
// rather than measured, so it is pure (tests/textFit.test.ts) and the same in the panel and on
// the board; the estimate is generous, because a handwritten face runs wider than a UI font.

const CJK_RANGES = "\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef";
const CJK = new RegExp(`[${CJK_RANGES}]`);
/** One CJK character, a run of other non-space characters (a word), or a run of spaces. */
const TOKENS = new RegExp(`[${CJK_RANGES}]|[^\\s${CJK_RANGES}]+|\\s+`, "g");

/** About how wide `text` sets at `fontSize` (px). */
export function textWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) units += CJK.test(ch) ? 1 : ch === " " ? 0.32 : 0.58;
  return units * fontSize;
}

/** Breaks `text` into lines no wider than `maxWidth` (words; CJK by character). */
export function wrapText(text: string, fontSize: number, maxWidth: number): string[] {
  const tokens = text.trim().match(TOKENS) ?? [];
  const lines: string[] = [];
  let line = "";
  for (const token of tokens) {
    const next = line + token;
    if (line.trim() && !/^\s+$/.test(token) && textWidth(next.trimEnd(), fontSize) > maxWidth) {
      lines.push(line.trimEnd());
      line = token;
    } else line = next;
  }
  if (line.trim()) lines.push(line.trim());
  return lines.length > 0 ? lines : [""];
}

export interface FittedLabel {
  lines: string[];
  fontSize: number;
}

/**
 * A label in at most `maxLines` lines within `maxWidth`: as is if it fits, else wrapped, else
 * set smaller (down to `minSize`). Never truncated.
 */
export function fitLabel(text: string, fontSize: number, maxWidth: number, maxLines = 2, minSize = 8): FittedLabel {
  if (textWidth(text, fontSize) <= maxWidth) return { lines: [text], fontSize };
  let lines = wrapText(text, fontSize, maxWidth);
  if (lines.length > maxLines) lines = balance(text, maxLines);
  const widest = Math.max(...lines.map((line) => textWidth(line, fontSize)));
  const size = widest > maxWidth ? Math.max(minSize, Math.floor(((fontSize * maxWidth) / widest) * 10) / 10) : fontSize;
  return { lines, fontSize: size };
}

/** `text` in `count` lines of about equal width, broken at spaces where there are any. */
function balance(text: string, count: number): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length < count) return [text.trim()];
  const target = text.length / count;
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && line.length + word.length / 2 > target && lines.length < count - 1) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  lines.push(line);
  return lines;
}
