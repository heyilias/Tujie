import { describe, expect, it } from "vitest";
import { CARD_MAX, CARD_MIN } from "@shared/board";
import type { Spec } from "@shared/contracts";
import {
  CARD_CHROME,
  CARD_TEXT,
  CARD_WAITING,
  MIN_TEXT,
  TEXT_SCALE,
  cardWant,
  drawingRoom,
  drawingTextOnScreen,
  grow,
  takeawayParts,
  takeawayText,
} from "@renderer/board/card";
import { writeOnClip } from "@renderer/board/draw";
import { MIN_LABEL, MIN_NOTE, boxFor, fitLabel } from "@renderer/primitives/textFit";
import { tokens } from "@renderer/theme/tokens";

describe("writeOnClip", () => {
  it("hides all at the start and keeps room past the last letter at the end", () => {
    expect(writeOnClip(0)).toBe("inset(-8px calc(100.0% + 0.0px) -8px -32px)");
    expect(writeOnClip(1)).toBe("inset(-8px calc(0.0% + -16.0px) -8px -32px)");
  });
});

describe("the card's size", () => {
  it("fits its drawing, at the text scale, plus the title and the note", () => {
    expect(cardWant({ width: 400, height: 200 })).toEqual({
      width: Math.round(400 * TEXT_SCALE + CARD_CHROME.side * 2 + 6),
      height: Math.round(200 * TEXT_SCALE + CARD_CHROME.head + CARD_CHROME.foot + 6),
    });
  });

  it("stays within its bounds", () => {
    expect(cardWant({ width: 2000, height: 2000 })).toEqual(CARD_MAX);
    expect(cardWant({ width: 10, height: 10 })).toEqual(CARD_MIN);
    expect(cardWant(null)).toEqual(CARD_WAITING);
  });

  it("gives the drawing the room of the biggest card the dock allows (its own px)", () => {
    const area = { x: 0, y: 0, width: 1536, height: 800 };
    // A narrow selection on the left: the card goes right, at full size.
    expect(drawingRoom({ x: 20, y: 40, width: 500, height: 200 }, area).width).toBe(Math.floor((CARD_MAX.width - 40) / TEXT_SCALE));
    // A wide selection: less room beside it, so the drawing gets a narrower (taller) room.
    const beside = drawingRoom({ x: 20, y: 40, width: 1100, height: 700 }, area);
    expect(beside.width).toBeLessThan(400);
  });

  it("only grows within a drawing", () => {
    expect(grow({ width: 300, height: 200 }, { width: 250, height: 260 })).toEqual({ width: 300, height: 260 });
    expect(grow(null, { width: 5, height: 6 })).toEqual({ width: 5, height: 6 });
  });
});

describe("legibility: text on the card is never too small to read", () => {
  it("shows labels at >= 15 px, notes at >= 14 px and the title at >= 22 px", () => {
    const { label, note } = drawingTextOnScreen();
    expect(label).toBeGreaterThanOrEqual(MIN_TEXT.label);
    expect(note).toBeGreaterThanOrEqual(MIN_TEXT.note);
    expect(CARD_TEXT.title).toBeGreaterThanOrEqual(MIN_TEXT.title);
    expect(CARD_TEXT.note).toBeGreaterThanOrEqual(MIN_TEXT.note);
    expect(CARD_TEXT.takeaway).toBeGreaterThanOrEqual(MIN_TEXT.note);
    expect(tokens.font.size.body * TEXT_SCALE).toBeGreaterThanOrEqual(MIN_TEXT.label);
  });

  it("never fits a label by shrinking it under the minimum", () => {
    const long = "Output gradient becomes weight and input gradients for every layer of the network";
    expect(fitLabel(long, tokens.font.size.body, 100, 3, MIN_LABEL).fontSize).toBeGreaterThanOrEqual(MIN_LABEL);
    expect(fitLabel(long, MIN_NOTE, 60, 2, MIN_NOTE).fontSize).toBeGreaterThanOrEqual(MIN_NOTE);
  });

  it("widens boxes for long labels rather than shrinking them", () => {
    const box = boxFor([{ label: "Output gradient becomes weight and input gradients" }], 13, 11, 120, 56, 240);
    expect(box.width).toBeGreaterThan(120);
    const short = boxFor([{ label: "Loss" }], 13, 11, 120, 56);
    expect(short).toEqual({ width: 120, height: 56 });
  });
});

describe("the takeaway under the drawing", () => {
  const spec = {
    summary:
      "Backpropagation runs a forward pass to cache activations, then applies the chain rule backward to get every gradient. An optimizer then updates the weights.",
    elements: [
      { id: "e1", label: "Forward pass", term_en: null, kind: "source" },
      { id: "e2", label: "Chain rule per layer", term_en: "chain rule", kind: "source" },
      { id: "e3", label: "Optimizer", term_en: "optimizer", kind: "source" },
    ],
    glossary: [],
  } as unknown as Spec;

  it("keeps about two lines, cut at a sentence", () => {
    expect(takeawayText(spec.summary).length).toBeLessThanOrEqual(130);
    expect(takeawayText(spec.summary)).toMatch(/gradient\.$/);
    expect(takeawayText("short.")).toBe("short.");
  });

  it("puts the key terms on their elements' chips", () => {
    const parts = takeawayParts(spec);
    expect(parts.map((p) => p.text).join("")).toBe(takeawayText(spec.summary));
    expect(parts.filter((p) => p.elementId)).toEqual([
      { text: "forward pass", elementId: "e1" },
      { text: "chain rule", elementId: "e2" },
    ]);
  });
});
