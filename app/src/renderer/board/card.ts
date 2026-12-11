// The explanation card: the size it asks for, the room its drawing lays out in, the scale it is
// shown at, and the takeaway line under it. Legibility is a hard rule here: the drawing is shown
// at TEXT_SCALE, never smaller, so its labels are >= 15 px and its notes >= 14 px on screen;
// a drawing that would not fit changes its layout (rows, a column) for the room it is given,
// and if it still does not fit the card scrolls. Pure (tests/boardCard.test.ts).
import { CARD_EDGE, CARD_GAP, CARD_MAX, CARD_MIN, dockCard } from "@shared/board";
import type { Spec } from "@shared/contracts";
import type { Rect } from "@shared/geometry";
import { MIN_LABEL, MIN_NOTE, textWidth } from "../primitives/textFit";

export interface Size {
  width: number;
  height: number;
}

/** The card's chrome (DIP): side padding, the title strip, the note line. */
export const CARD_CHROME = { side: 20, head: 70, foot: 44 } as const;
/** The scale a drawing is shown at in the card: always this, never shrunk to fit. */
export const TEXT_SCALE = 1.16;
/**
 * A drawing too tall for the card is zoomed out (down to this) before the card scrolls: one look
 * beats scrolling. At this zoom labels are still ~12 px on screen, ordinary interface text.
 */
export const MIN_FIT_ZOOM = 0.95;

/**
 * The zoom a drawing is shown at: TEXT_SCALE when it fits the card's body; less when it is too
 * tall (never below MIN_FIT_ZOOM, past which the card scrolls). `natural` is the drawing's own
 * size, `bodyHeight` the card's room for it on screen.
 */
export function fitZoom(natural: Size | null, bodyHeight: number): number {
  if (!natural || natural.height <= 0 || bodyHeight <= 0) return TEXT_SCALE;
  const fits = (bodyHeight - SLACK) / natural.height;
  if (fits >= TEXT_SCALE) return TEXT_SCALE;
  return Math.max(MIN_FIT_ZOOM, Math.floor(fits * 100) / 100);
}

/** The smallest text on the card, on screen (px). */
export const MIN_TEXT = { label: 15, note: 14, title: 22 } as const;
/** The card's own text (CSS px, unscaled): the title, the voice's note, the takeaway. */
export const CARD_TEXT = { title: 22, note: 17, takeaway: 15 } as const;
/** What the card asks for before there is anything to measure (the reading state). */
export const CARD_WAITING: Size = { width: 380, height: 230 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The smallest a drawing's labels and notes can be set in the card, on screen (px). */
export function drawingTextOnScreen(): { label: number; note: number } {
  return { label: MIN_LABEL * TEXT_SCALE, note: MIN_NOTE * TEXT_SCALE };
}

/** A few px over the zoomed size, so sub-pixel rounding never shows a scrollbar. */
const SLACK = 6;

/**
 * The card a drawing of `natural` size (its own px, before TEXT_SCALE) wants: wide enough for
 * its title too (one line at CARD_TEXT.title, after the logo), up to CARD_MAX.
 */
export function cardWant(natural: Size | null, title?: string | null): Size {
  if (!natural || natural.width <= 0 || natural.height <= 0) return CARD_WAITING;
  const titleWidth = title ? textWidth(title, CARD_TEXT.title) * 1.08 + 72 : 0;
  const width = Math.max(natural.width * TEXT_SCALE + CARD_CHROME.side * 2 + SLACK, titleWidth);
  return {
    width: Math.round(clamp(width, CARD_MIN.width, CARD_MAX.width)),
    height: Math.round(clamp(natural.height * TEXT_SCALE + CARD_CHROME.head + CARD_CHROME.foot + SLACK, CARD_MIN.height, CARD_MAX.height)),
  };
}

/**
 * The room a drawing has (its own px): the biggest card the dock would give beside `selection`
 * (or CARD_MAX, centred, with no selection), less the chrome, at TEXT_SCALE. Beside a wide
 * selection that is the short strip itself, not the strip grown over the selection: the drawing
 * lays out as flat as it can there, so the card covers as few of the selection's lines as it can.
 */
export function drawingRoom(selection: Rect | null, area: Rect): Size {
  const card = selection ? dockCard(selection, CARD_MAX, area, CARD_GAP, CARD_EDGE, CARD_MIN, false).rect : { width: Math.min(CARD_MAX.width, area.width), height: Math.min(CARD_MAX.height, area.height) };
  return {
    width: Math.max(120, Math.floor((card.width - CARD_CHROME.side * 2) / TEXT_SCALE)),
    height: Math.max(80, Math.floor((card.height - CARD_CHROME.head - CARD_CHROME.foot) / TEXT_SCALE)),
  };
}

/** The bigger of two measurements: within one drawing the card only grows (no bouncing). */
export function grow(previous: Size | null, next: Size): Size {
  if (!previous) return next;
  return { width: Math.max(previous.width, next.width), height: Math.max(previous.height, next.height) };
}

// ---- the takeaway: one or two handwritten lines under the drawing, key terms on chips ----

export interface TakeawayPart {
  text: string;
  /** The element whose chip it is on (its colour matches that element's lines on the page). */
  elementId?: string;
}

/** About two lines' worth (characters). */
export const TAKEAWAY_CHARS = 120;
const MAX_CHIPS = 4;

/** The summary's first sentence(s), up to about `max` characters, cut at a word or sentence end. */
export function takeawayText(summary: string, max = TAKEAWAY_CHARS): string {
  const text = summary.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?。！？]+[.!?。！？]+/g) ?? [];
  let out = "";
  for (const s of sentences) {
    if ((out + s).trim().length > max) break;
    out += s;
  }
  if (out.trim()) return out.trim();
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[,;:，；：\s]+$/, "")}…`;
}

/**
 * The takeaway split into plain runs and key terms, each term on the chip of the element it
 * names (its English term, its label, or a glossary entry that is part of its label).
 */
export function takeawayParts(spec: Pick<Spec, "summary" | "elements" | "glossary">, max = TAKEAWAY_CHARS): TakeawayPart[] {
  const text = takeawayText(spec.summary, max);
  if (!text) return [];
  const terms: { term: string; elementId: string }[] = [];
  const add = (term: string | null | undefined, elementId: string) => {
    const t = term?.trim();
    if (t && t.length >= 2 && !terms.some((x) => x.term.toLowerCase() === t.toLowerCase())) terms.push({ term: t, elementId });
  };
  for (const e of spec.elements) add(e.term_en, e.id);
  for (const e of spec.elements) if (e.label.length <= 24) add(e.label, e.id);
  for (const g of spec.glossary ?? []) {
    for (const term of [g.en, g.zh]) {
      const owner = spec.elements.find((e) => `${e.label} ${e.term_en ?? ""}`.toLowerCase().includes(term.toLowerCase()));
      if (owner) add(term, owner.id);
    }
  }
  // Longest terms first, so "chain rule" wins over "rule"; at most one chip per element.
  terms.sort((a, b) => b.term.length - a.term.length);
  const lower = text.toLowerCase();
  const found: { start: number; end: number; elementId: string }[] = [];
  for (const { term, elementId } of terms) {
    if (found.length >= MAX_CHIPS || found.some((f) => f.elementId === elementId)) continue;
    const start = lower.indexOf(term.toLowerCase());
    if (start < 0) continue;
    const end = start + term.length;
    if (found.some((f) => start < f.end && end > f.start)) continue;
    found.push({ start, end, elementId });
  }
  found.sort((a, b) => a.start - b.start);
  const parts: TakeawayPart[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start > at) parts.push({ text: text.slice(at, f.start) });
    parts.push({ text: text.slice(f.start, f.end), elementId: f.elementId });
    at = f.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
