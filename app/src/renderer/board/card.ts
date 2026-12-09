// The explanation card's size: the drawing's own size plus the card's chrome (title, note),
// within CARD_MIN..CARD_MAX; and the scale the drawing is shown at in the card it got (the dock
// may give less room than asked). Pure (tests/boardCard.test.ts).
import { CARD_MAX, CARD_MIN } from "@shared/board";

export interface Size {
  width: number;
  height: number;
}

/** The card's chrome (DIP): side padding, the title strip, the note line. */
export const CARD_CHROME = { side: 20, head: 64, foot: 42 } as const;
/** A drawing is never shown smaller than this in its card (it scrolls the eye, not the text). */
export const MIN_SCALE = 0.45;
/** What the card asks for before there is anything to measure (the reading state). */
export const CARD_WAITING: Size = { width: 380, height: 230 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The card a drawing of `natural` size wants. */
export function cardWant(natural: Size | null): Size {
  if (!natural || natural.width <= 0 || natural.height <= 0) return CARD_WAITING;
  return {
    width: Math.round(clamp(natural.width + CARD_CHROME.side * 2, CARD_MIN.width, CARD_MAX.width)),
    height: Math.round(clamp(natural.height + CARD_CHROME.head + CARD_CHROME.foot, CARD_MIN.height, CARD_MAX.height)),
  };
}

/** The drawing's scale in a card of `card` size: whole, never blown up, never below MIN_SCALE. */
export function cardScale(card: Size, natural: Size | null): number {
  if (!natural || natural.width <= 0 || natural.height <= 0) return 1;
  const room = { width: card.width - CARD_CHROME.side * 2, height: card.height - CARD_CHROME.head - CARD_CHROME.foot };
  return clamp(Math.min(1, room.width / natural.width, room.height / natural.height), MIN_SCALE, 1);
}

/** The bigger of two measurements: within one drawing the card only grows (no bouncing). */
export function grow(previous: Size | null, next: Size): Size {
  if (!previous) return next;
  return { width: Math.max(previous.width, next.width), height: Math.max(previous.height, next.height) };
}
