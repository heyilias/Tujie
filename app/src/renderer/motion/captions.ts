// Reel-style captions: the words being spoken, a few at a time, the current one popping in. Pure
// (tests/captions.test.ts): the clip's text, its word marks and the time into it give the words
// on screen. Without marks, the words are spread over the clip by their length.
import type { WordMark } from "@shared/contracts";

export interface CaptionWord {
  text: string;
  /** Already said, being said, or still to come. */
  state: "past" | "now" | "next";
}

export interface Caption {
  /** Which group of the clip is on screen (a new group replaces the last one). */
  group: number;
  /** The word being said, counted in the whole clip (-1 before the first). */
  word: number;
  words: CaptionWord[];
}

/** At most this many words on screen at once (a short line, read at a glance). */
export const CAPTION_WORDS = 6;
/** Chinese has no spaces: it is shown this many characters a "word" when there are no marks. */
const CJK_CHUNK = 2;

const CJK = /[㐀-鿿豈-﫿]/;
/** A group may end after one of these (once it has a few words). */
const BREAK = /[.,;:!?。，；：！？、)）]$/;

interface Token {
  text: string;
  ms: number;
}

/** The clip's words with when each starts: from its marks, else spread over its length. */
export function captionTokens(text: string, marks: WordMark[], durationMs: number): Token[] {
  const usable = marks.filter((m) => m.end > m.start && m.start >= 0 && m.end <= text.length).sort((a, b) => a.start - b.start);
  if (usable.length > 0) {
    // Each word runs to the next one, so the punctuation after it stays with it.
    return usable
      .map((mark, i) => ({ text: text.slice(mark.start, usable[i + 1]?.start ?? text.length).trim(), ms: mark.ms }))
      .filter((t) => t.text !== "");
  }
  const words = CJK.test(text) && !/\s/.test(text.trim()) ? chunks(text.trim(), CJK_CHUNK) : text.split(/\s+/).filter(Boolean);
  const total = words.reduce((sum, w) => sum + w.length, 0) || 1;
  let at = 0;
  return words.map((word) => {
    const token = { text: word, ms: Math.round((at / total) * Math.max(0, durationMs)) };
    at += word.length;
    return token;
  });
}

function chunks(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

/** The clip's words cut into short lines: at most CAPTION_WORDS, ending at punctuation when it can. */
export function captionGroups(tokens: { text: string }[], max = CAPTION_WORDS): number[][] {
  const groups: number[][] = [];
  let group: number[] = [];
  tokens.forEach((token, i) => {
    group.push(i);
    const left = tokens.length - 1 - i;
    if (group.length >= max || (Number.isFinite(max) && group.length >= 3 && BREAK.test(token.text) && left > 1)) {
      groups.push(group);
      group = [];
    }
  });
  if (group.length > 0) {
    // A last line of one word joins the line before it.
    if (group.length === 1 && groups.length > 0 && groups[groups.length - 1]!.length < max + 1) groups[groups.length - 1]!.push(...group);
    else groups.push(group);
  }
  return groups;
}

/** The caption `ms` into a clip (`max` words a line: Infinity shows them all); null when the clip has no words. */
export function captionAt(text: string, marks: WordMark[], durationMs: number, ms: number, max = CAPTION_WORDS): Caption | null {
  const tokens = captionTokens(text, marks, durationMs);
  if (tokens.length === 0) return null;
  let word = -1;
  for (let i = 0; i < tokens.length; i += 1) if (tokens[i]!.ms <= ms) word = i;
  const groups = captionGroups(tokens, max);
  const group = Math.max(0, groups.findIndex((g) => g.includes(Math.max(0, word))));
  return {
    group,
    word,
    words: groups[group]!.map((i) => ({ text: tokens[i]!.text, state: i < word ? "past" : i === word ? "now" : "next" })),
  };
}

/** Changes only when the line or the word changes: the board re-renders the caption then. */
export function captionKey(clip: number, caption: Caption | null): string {
  return caption ? `${clip}:${caption.group}:${caption.word}` : "";
}
