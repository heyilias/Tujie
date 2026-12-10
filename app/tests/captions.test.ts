// Reel-style captions: which words are on screen, and which one is being said.
import { describe, expect, it } from "vitest";
import { CAPTION_WORDS, captionAt, captionGroups, captionKey, captionTokens } from "@renderer/motion/captions";
import { planMotion, INTRO_MS } from "@renderer/motion/beats";

const text = "Errors flow backwards, telling every weight how much it should change next time.";
// One mark per word, 300 ms apart (as Edge reports them: the word without its punctuation).
const marks = [...text.matchAll(/[A-Za-z]+/g)].map((m, i) => ({ ms: i * 300, start: m.index!, end: m.index! + m[0].length }));

describe("captions", () => {
  it("takes each word's punctuation along from its mark", () => {
    const tokens = captionTokens(text, marks, 4000);
    expect(tokens.slice(0, 3)).toEqual([
      { text: "Errors", ms: 0 },
      { text: "flow", ms: 300 },
      { text: "backwards,", ms: 600 },
    ]);
    expect(tokens.at(-1)!.text).toBe("time.");
  });

  it("cuts short lines, ending at punctuation when it can, with no one-word last line", () => {
    const groups = captionGroups(captionTokens(text, marks, 4000));
    expect(groups[0]).toEqual([0, 1, 2]); // "Errors flow backwards,"
    expect(groups.every((g) => g.length <= CAPTION_WORDS + 1)).toBe(true);
    expect(groups.flat()).toEqual([...Array(13).keys()]);
    expect(groups.at(-1)!.length).toBeGreaterThan(1);
  });

  it("marks the word being said, the ones before and the ones to come", () => {
    const c = captionAt(text, marks, 4000, 350)!;
    expect(c.group).toBe(0);
    expect(c.word).toBe(1);
    expect(c.words.map((w) => w.state)).toEqual(["past", "now", "next"]);
    const later = captionAt(text, marks, 4000, 3700)!;
    expect(later.group).toBeGreaterThan(0);
    expect(later.words.at(-1)).toEqual({ text: "time.", state: "now" });
  });

  it("before the first word: the first line, nothing said yet", () => {
    const c = captionAt(text, marks.map((m) => ({ ...m, ms: m.ms + 200 })), 4000, 0)!;
    expect(c.word).toBe(-1);
    expect(c.words.every((w) => w.state === "next")).toBe(true);
  });

  it("shows a whole sentence when asked (the hook, big)", () => {
    const c = captionAt(text, marks, 4000, 0, Infinity)!;
    expect(c.words).toHaveLength(13);
  });

  it("spreads the words over the clip without marks, Chinese two characters at a time", () => {
    const tokens = captionTokens("one three fivee", [], 1000);
    expect(tokens.map((t) => t.ms)).toEqual([0, 231, 615]); // by length: 3, 5, 5 letters
    expect(captionTokens("反向传播把误差", [], 700).map((t) => t.text)).toEqual(["反向", "传播", "把误", "差"]);
  });

  it("ignores marks that point outside the text, and has nothing for an empty clip", () => {
    expect(captionTokens("Hi there", [{ ms: 0, start: 0, end: 99 }], 500).map((t) => t.text)).toEqual(["Hi", "there"]);
    expect(captionAt("  ", [], 500, 0)).toBeNull();
  });

  it("changes key only when the line or the word changes", () => {
    const a = captionAt(text, marks, 4000, 310);
    const b = captionAt(text, marks, 4000, 590);
    const c = captionAt(text, marks, 4000, 610);
    expect(captionKey(0, a)).toBe(captionKey(0, b));
    expect(captionKey(0, c)).not.toBe(captionKey(0, b));
    expect(captionKey(0, null)).toBe("");
  });
});

describe("the intro after a hook already heard", () => {
  const steady = { items: new Map([["e1", { id: "e1", start: 0, duration: 1000 }]]), end: 1000 };
  const input = { script: [{ element_id: "e1", motion: null as never, note: "" }], narration: [], steady, voiced: false, lesson: { hook: "Errors flow backwards.", analogy: "" } };
  it("goes straight to the compact line", () => {
    expect(planMotion(input).intro!.end).toBe(INTRO_MS);
    expect(planMotion({ ...input, heard: true }).intro!.end).toBe(0);
  });
});
