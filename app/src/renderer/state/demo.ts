// Demo mode: turns a recorded spec and its source into the same stream events the agent sends,
// so the reducer, the renderers, hover and the highlight all work exactly as in a live run.
// Grounding is recomputed here the simple way (find the quote, the cell, the lines), because
// recorded fixtures carry the spec and the source but not the agent's grounding results.
import type { Element, GroundingResult, Source, Spec, StreamEvent } from "@shared/contracts";
import type { DemoReplay } from "@shared/ipc/channels";

type Box = [number, number, number, number];

const normalise = (text: string) => text.replace(/\s+/g, " ").toLowerCase();

/** Index of `quote` in `text`, ignoring case and runs of whitespace; returns [start, end) in `text`. */
export function findQuote(text: string, quote: string): [number, number] | null {
  const needle = normalise(quote).trim();
  if (!needle) return null;
  // Map each character of the normalised text back to its index in the original.
  const map: number[] = [];
  let flat = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      if (flat.endsWith(" ")) continue;
      flat += " ";
    } else flat += ch.toLowerCase();
    map.push(i);
  }
  const at = flat.indexOf(needle);
  if (at < 0) return null;
  return [map[at]!, map[at + needle.length - 1]! + 1];
}

function groundElement(element: Element, source: Source): GroundingResult {
  const anchor = element.anchor;
  const fail = (reason: string): GroundingResult => ({ element_id: element.id, ok: false, reason });
  if (element.kind === "added" || !anchor) return fail("no anchor");

  if ("row" in anchor) {
    const region = source.regions.find((r) => r.id === anchor.region);
    const cell = region?.cells?.[anchor.row]?.[anchor.col];
    if (!region || !cell) return fail("cell not found");
    const range = findQuote(source.text, cell.text);
    return { element_id: element.id, ok: true, char_range: range, boxes: [(cell.box as Box | null | undefined) ?? region.box] };
  }

  if ("box" in anchor) {
    // A part of a figure: crop pixels, moved to the screen like the agent's box checker does.
    const [left, top] = source.screen_rect as Box;
    const [x1, y1, x2, y2] = anchor.box;
    return { element_id: element.id, ok: true, boxes: [[x1 + left, y1 + top, x2 + left, y2 + top]] };
  }

  const range = findQuote(source.text, anchor.quote);
  const region = "region" in anchor ? source.regions.find((r) => r.id === anchor.region) : undefined;
  const inText = range
    ? source.regions.find((r) => r.text && findQuote(r.text, anchor.quote))
    : undefined;
  const box = (region ?? inText ?? source.regions[0])?.box;
  if (!range && !region) return fail("quote not found");
  return { element_id: element.id, ok: true, char_range: range, boxes: box ? [box] : [] };
}

export function demoGrounding(spec: Spec, source: Source): GroundingResult[] {
  return spec.elements.map((element) => groundElement(element, source));
}

/** The events a live run would have produced for this drawing, in order. */
export function demoEvents(replay: DemoReplay, requestId = `demo-${replay.name}`): StreamEvent[] {
  const { spec, source } = replay;
  return [
    { event: "routed", request_id: requestId, protocol_version: 1, visual_type: spec.type, language: spec.language },
    { event: "spec_final", request_id: requestId, spec, grounding: demoGrounding(spec, source), source },
    { event: "done", request_id: requestId, total_ms: 0, total_cost_cny: 0 },
  ];
}
