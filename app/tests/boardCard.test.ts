import { describe, expect, it } from "vitest";
import { CARD_MAX, CARD_MIN } from "@shared/board";
import { CARD_CHROME, CARD_WAITING, MIN_SCALE, cardScale, cardWant, grow } from "@renderer/board/card";
import { writeOnClip } from "@renderer/board/draw";

describe("writeOnClip", () => {
  it("hides all at the start and keeps room past the last letter at the end", () => {
    expect(writeOnClip(0)).toBe("inset(-8px calc(100.0% + 0.0px) -8px -32px)");
    expect(writeOnClip(1)).toBe("inset(-8px calc(0.0% + -16.0px) -8px -32px)");
  });
});

describe("the card's size", () => {
  it("fits its drawing plus the title and the note", () => {
    expect(cardWant({ width: 400, height: 200 })).toEqual({
      width: 400 + CARD_CHROME.side * 2,
      height: 200 + CARD_CHROME.head + CARD_CHROME.foot,
    });
  });

  it("stays within its bounds", () => {
    expect(cardWant({ width: 2000, height: 2000 })).toEqual(CARD_MAX);
    expect(cardWant({ width: 10, height: 10 })).toEqual(CARD_MIN);
    expect(cardWant(null)).toEqual(CARD_WAITING);
  });

  it("shrinks the drawing into the room it got, never below the minimum, never up", () => {
    expect(cardScale(cardWant({ width: 400, height: 200 }), { width: 400, height: 200 })).toBe(1);
    expect(cardScale({ width: 340, height: 400 }, { width: 600, height: 200 })).toBeCloseTo(0.5, 2);
    expect(cardScale({ width: 320, height: 200 }, { width: 3000, height: 3000 })).toBe(MIN_SCALE);
  });

  it("only grows within a drawing", () => {
    expect(grow({ width: 300, height: 200 }, { width: 250, height: 260 })).toEqual({ width: 300, height: 260 });
    expect(grow(null, { width: 5, height: 6 })).toEqual({ width: 5, height: 6 });
  });
});
