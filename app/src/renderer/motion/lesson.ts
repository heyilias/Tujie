// The lesson intro: the hook (the one-sentence intuition) written on word by word in the card's
// header area in the handwritten face, the analogy as a smaller line under it, a gradient
// underline sweeping under the hook; then it settles into one compact line above the drawing.
// Pure: the frame for a moment on the intro's clock (tests/motion.test.ts).
import { easeInOutCubic, easeOutCubic, span } from "./ease";
import type { Intro } from "./beats";

export const LESSON = {
  /** The first word starts this long into the intro. */
  delay: 180,
  /** Between one word and the next. */
  stagger: 70,
  /** One word's fade and rise. */
  word: 320,
  underline: 560,
  /** The move from the big intro into the compact line. */
  settle: 480,
  /** The drawing behind the big intro fades to this. */
  behind: 0.16,
} as const;

const ch = (code: number) => String.fromCharCode(code);
/** Chinese, Japanese and full-width characters (U+3000-U+9FFF, U+FF00-U+FFEF). */
const CJK = new RegExp(`[${ch(0x3000)}-${ch(0x9fff)}${ch(0xff00)}-${ch(0xffef)}]`);
const PUNCT = /[，。、；：！？,.;:!?）)」』”]/;

/**
 * The hook or the analogy cut into the pieces that are written on one after another: words,
 * with Chinese in pairs of characters (punctuation stays with the piece before it).
 */
export function lessonTokens(text: string): string[] {
  const out: string[] = [];
  for (const part of text.trim().split(/(\s+)/)) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      if (out.length > 0) out[out.length - 1] += " ";
      continue;
    }
    if (!CJK.test(part)) {
      out.push(part);
      continue;
    }
    const chars = [...part];
    let piece = "";
    chars.forEach((ch, i) => {
      piece += ch;
      const next = chars[i + 1];
      const words = [...piece].filter((c) => !PUNCT.test(c)).length;
      if (PUNCT.test(ch) || (words >= 2 && !(next && PUNCT.test(next)))) {
        out.push(piece);
        piece = "";
      }
    });
    if (piece) out.push(piece);
  }
  return out;
}

export interface LessonFrame {
  /** Opacity of the big intro (0: hidden). */
  big: number;
  /** 0..1: how far the big intro has moved into the compact line. */
  settle: number;
  /** Opacity of the compact line. */
  compact: number;
  /** Each hook word's progress (0 hidden … 1 written), in the big intro or the compact line. */
  hook: number[];
  analogy: number[];
  underline: number;
  /** Opacity of the drawing behind the intro (1 = untouched). */
  drawing: number;
}

/**
 * The lesson at `ms` on its clock. A big intro plays while `ms < intro.end`; with `end` 0 the
 * hook is written straight into the compact line. `ms` null: nothing to show yet.
 */
export function lessonAt(intro: Intro, ms: number | null, hookCount: number, analogyCount: number, reduced = false): LessonFrame {
  const hidden: LessonFrame = { big: 0, settle: 0, compact: 0, hook: Array(hookCount).fill(0), analogy: Array(analogyCount).fill(0), underline: 0, drawing: 1 };
  if (ms === null || ms < 0) return hidden;
  const word = (i: number, from: number) =>
    reduced ? easeOutCubic(span(ms, from, 260)) : easeOutCubic(span(ms, from + i * LESSON.stagger, LESSON.word));
  const hookDone = LESSON.delay + hookCount * LESSON.stagger;
  const hook = Array.from({ length: hookCount }, (_, i) => word(i, LESSON.delay));
  const analogyFrom = hookDone + 220;
  const analogy = Array.from({ length: analogyCount }, (_, i) => word(i, analogyFrom));
  const underline = reduced ? easeOutCubic(span(ms, LESSON.delay, 260)) : easeInOutCubic(span(ms, hookDone * 0.6, LESSON.underline));

  if (intro.end <= 0) {
    // Straight into the compact line (no voice to say it first).
    return { big: 0, settle: 1, compact: 1, hook, analogy: analogy.map(() => 0), underline, drawing: 1 };
  }
  const settleFrom = Math.max(hookDone + 200, intro.end - LESSON.settle);
  const settle = easeInOutCubic(span(ms, settleFrom, LESSON.settle));
  const behind = easeOutCubic(span(ms, 0, 300)) * (1 - settle);
  if (settle >= 1) return { big: 0, settle: 1, compact: 1, hook: hook.map(() => 1), analogy: analogy.map(() => 0), underline: 1, drawing: 1 };
  return {
    big: 1 - (reduced ? settle : Math.max(0, settle * 1.6 - 0.6)),
    settle,
    compact: reduced ? settle : easeOutCubic(span(settle, 0.45, 0.55)),
    hook,
    analogy,
    underline,
    drawing: 1 - (1 - LESSON.behind) * behind,
  };
}
