// The board's timeline: when each element draws itself, as a pure function of one number, the
// board's time in ms. With a voice that number is the conductor's playhead laid end to end
// across the clips (an element starts drawing when the voice reaches it, like a teacher at a
// lightboard); without one it is a steady clock and elements draw one after another.
// Connectors draw after both their endpoints, edge labels ride on their connector.
// Pure, so every frame of a drawing is testable (tests/boardTimeline.test.ts).
import type { ScriptSegment, Spec } from "@shared/contracts";
import type { BoardClip, BoardClock } from "@shared/board";
import type { Playhead } from "../state/conductor";

export interface Pace {
  /** Steady pace: from one element's start to the next. */
  stepMs: number;
  /** How long one element takes to draw (shape, then its label). */
  drawMs: number;
  /** How long a connector takes to draw. */
  edgeMs: number;
  /** Reduced motion: the fade that replaces drawing. */
  fadeMs: number;
}

export const PACE: Pace = { stepMs: 950, drawMs: 1150, edgeMs: 520, fadeMs: 260 };

export interface DrawItem {
  id: string;
  start: number;
  duration: number;
}

export interface EdgeItem {
  /** `from->to`, as the renderer tags the connector (data-edge-from / data-edge-to). */
  key: string;
  from: string;
  to: string;
  labelId: string | null;
  start: number;
  duration: number;
}

export interface BoardSchedule {
  /** Elements in the order they draw. */
  order: string[];
  items: Map<string, DrawItem>;
  edges: EdgeItem[];
  /** When the last stroke is finished. */
  end: number;
}

export interface SpecEdge {
  from: string;
  to: string;
  labelId: string | null;
}

/** The connectors a spec draws (flow and concept map), with the element that labels each. */
export function specEdges(spec: Pick<Spec, "type" | "body">): SpecEdge[] {
  const body = spec.body as { edges?: { source: string; target: string; label_id?: string | null; relation_id?: string | null }[] };
  if ((spec.type !== "flow" && spec.type !== "concept_map") || !Array.isArray(body.edges)) return [];
  return body.edges.map((edge) => ({
    from: edge.source,
    to: edge.target,
    labelId: (spec.type === "flow" ? edge.label_id : edge.relation_id) ?? null,
  }));
}

export const edgeKey = (from: string, to: string) => `${from}->${to}`;

/**
 * The order elements are written in without a voice: the script's (it is the narration order),
 * then any others in the spec's order. Edge labels are left out: they ride on their connector.
 */
export function drawOrder(spec: Pick<Spec, "elements" | "type" | "body">, script: Pick<ScriptSegment, "element_id">[]): string[] {
  const labels = new Set(specEdges(spec).flatMap((e) => (e.labelId ? [e.labelId] : [])));
  const known = new Set(spec.elements.map((e) => e.id));
  const order: string[] = [];
  const add = (id: string) => {
    if (known.has(id) && !labels.has(id) && !order.includes(id)) order.push(id);
  };
  script.forEach((s) => add(s.element_id));
  spec.elements.forEach((e) => add(e.id));
  return order;
}

/** When each clip starts, on the board's time line (clips play back to back). */
export function clipStarts(narration: Pick<BoardClip, "durationMs">[]): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const clip of narration) {
    starts.push(at);
    at += Math.max(0, clip.durationMs);
  }
  return starts;
}

export function narrationLength(narration: Pick<BoardClip, "durationMs">[]): number {
  return narration.reduce((sum, clip) => sum + Math.max(0, clip.durationMs), 0);
}

/** The conductor's playhead (which clip, how far into it) → the board's time. */
export function playheadMs(narration: Pick<BoardClip, "durationMs">[], head: Playhead | null): number {
  if (!head || head.clip < 0) return 0;
  const starts = clipStarts(narration);
  const clip = Math.min(head.clip, narration.length - 1);
  if (clip < 0) return 0;
  const duration = Math.max(0, narration[clip]!.durationMs);
  return starts[clip]! + Math.max(0, Math.min(head.ms, duration || head.ms));
}

/** The board's time → which clip is playing and how far into it (null outside the narration). */
export function clipAt(narration: Pick<BoardClip, "durationMs">[], ms: number): Playhead | null {
  if (ms < 0) return null;
  const starts = clipStarts(narration);
  for (let i = narration.length - 1; i >= 0; i -= 1) {
    if (ms >= starts[i]!) return ms < starts[i]! + narration[i]!.durationMs ? { clip: i, ms: ms - starts[i]! } : null;
  }
  return null;
}

export interface ScheduleInput {
  spec: Pick<Spec, "elements" | "type" | "body">;
  script: Pick<ScriptSegment, "element_id">[];
  narration: Pick<BoardClip, "elementId" | "durationMs">[];
  voiced: boolean;
}

/** Every element's and connector's draw window, on the board's time line. */
export function scheduleBoard(input: ScheduleInput, pace: Pace = PACE): BoardSchedule {
  const { spec, script, narration, voiced } = input;
  const edges = specEdges(spec);
  const order = drawOrder(spec, script);
  const items = new Map<string, DrawItem>();

  if (voiced) {
    // An element starts when the voice first reaches it; one it never reaches follows the
    // element before it in the spec (or opens the drawing).
    const starts = clipStarts(narration);
    narration.forEach((clip, i) => {
      if (!items.has(clip.elementId)) items.set(clip.elementId, { id: clip.elementId, start: starts[i]!, duration: pace.drawMs });
    });
    let previous = 0;
    for (const element of spec.elements) {
      const spoken = items.get(element.id);
      if (spoken) previous = spoken.start;
      else if (order.includes(element.id)) items.set(element.id, { id: element.id, start: previous + 300, duration: pace.drawMs });
    }
  } else {
    order.forEach((id, i) => items.set(id, { id, start: i * pace.stepMs, duration: pace.drawMs }));
  }

  const endOf = (id: string) => {
    const item = items.get(id);
    return item ? item.start + item.duration : 0;
  };
  const edgeItems: EdgeItem[] = edges.map((edge) => ({
    key: edgeKey(edge.from, edge.to),
    from: edge.from,
    to: edge.to,
    labelId: edge.labelId,
    start: Math.max(endOf(edge.from), endOf(edge.to)),
    duration: pace.edgeMs,
  }));
  // A label is written once its connector is half drawn, or when the voice reaches it if later.
  for (const edge of edgeItems) {
    if (!edge.labelId) continue;
    const own = items.get(edge.labelId);
    const start = Math.max(own?.start ?? 0, edge.start + edge.duration * 0.5);
    items.set(edge.labelId, { id: edge.labelId, start, duration: Math.min(pace.drawMs, 800) });
  }
  // Any element left (a label of an edge that was not drawn) opens the drawing.
  for (const element of spec.elements) if (!items.has(element.id)) items.set(element.id, { id: element.id, start: 0, duration: pace.drawMs });

  const fullOrder = [...items.values()].sort((a, b) => a.start - b.start).map((item) => item.id);
  const end = Math.max(0, ...[...items.values()].map((i) => i.start + i.duration), ...edgeItems.map((e) => e.start + e.duration));
  return { order: fullOrder, items, edges: edgeItems, end };
}

/** How far an item is drawn at `ms`: 0 before it starts, 1 once done. */
export function progressAt(item: { start: number; duration: number } | undefined, ms: number): number {
  if (!item) return 1;
  if (ms <= item.start) return 0;
  if (item.duration <= 0) return 1;
  return Math.min(1, (ms - item.start) / item.duration);
}

/** Reduced motion: the same moments, but a short fade instead of a drawn stroke. */
export function fadeAt(item: { start: number } | undefined, ms: number, pace: Pace = PACE): number {
  if (!item) return 1;
  if (ms <= item.start) return 0;
  return Math.min(1, (ms - item.start) / pace.fadeMs);
}

/**
 * The element the board is about at `ms`: the one whose clip is playing (with a voice), or the
 * one drawn last (steady), held until the next starts. Null before the first and after the end.
 */
export function currentAt(
  schedule: BoardSchedule,
  narration: Pick<BoardClip, "elementId" | "durationMs">[],
  voiced: boolean,
  ms: number,
  pace: Pace = PACE,
): string | null {
  if (voiced) {
    const head = clipAt(narration, ms);
    return head ? narration[head.clip]!.elementId : null;
  }
  let current: DrawItem | null = null;
  for (const id of schedule.order) {
    const item = schedule.items.get(id)!;
    if (item.start <= ms && (!current || item.start >= current.start)) current = item;
  }
  if (!current) return null;
  return ms < current.start + Math.max(current.duration, pace.stepMs) ? current.id : null;
}

/**
 * Splits one element's progress among its strokes (a box, then its label, then its English
 * term), each a window of the whole, slightly overlapping so the pen never stops dead.
 */
export function strokeWindows(weights: number[], overlap = 0.15): [number, number][] {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (weights.length === 0) return [];
  if (total <= 0) return weights.map(() => [0, 1]);
  let at = 0;
  return weights.map((weight) => {
    const share = Math.max(0, weight) / total;
    const from = Math.max(0, at - overlap * share);
    at += share;
    return [from, Math.min(1, at)];
  });
}

/** One stroke's own progress, from its element's progress and its window. */
export function strokeProgress(p: number, window: [number, number]): number {
  const [from, to] = window;
  if (p <= from) return 0;
  if (p >= to) return 1;
  return (p - from) / (to - from || 1);
}

/** Ease for pen strokes: quick start, gentle landing (like a hand). */
export function easeStroke(p: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 2.2);
}

/** Never run the clock more than this past its last report (the voice may have stalled). */
export const MAX_EXTRAPOLATION_MS = 400;

/** The board's time now, from the last clock report. */
export function clockNow(clock: Pick<BoardClock, "ms" | "playing" | "at">, now: number): number {
  if (!clock.playing) return clock.ms;
  return clock.ms + Math.max(0, Math.min(now - clock.at, MAX_EXTRAPOLATION_MS));
}

/** The voice's playhead now (board ms), or null while there is no voice to follow yet. */
export function voiceNow(clock: BoardClock, now: number): number | null {
  if (!clock.voice) return null;
  return clockNow({ ...clock.voice, at: clock.at }, now);
}

/** A drop bigger than this is a replay or a seek; anything smaller is clock jitter. */
export const RESET_MS = 1500;

/**
 * Board time that never steps back: an extrapolated frame may run a little ahead of the next
 * report (the voice stalled, a message came late), and the pen must not un-draw for it. A big
 * drop is a replay and is taken as is.
 */
export function monotonic(previous: number | null, next: number | null): number | null {
  if (next === null || previous === null) return next;
  return next < previous - RESET_MS ? next : Math.max(previous, next);
}

// ---- the drawing's two clocks ------------------------------------------------------------------

/**
 * The board's two times. `draw` is the steady pen, running from the moment the drawing arrives;
 * `voice` is the narration's playhead once audio plays (null before, and without a voice).
 * The drawing never waits for the voice: each element is as far drawn as the faster of the two
 * says, so what is drawn stays drawn, and the voice only moves the highlight and the word marks.
 */
export interface BoardTimes {
  draw: number;
  voice: number | null;
}

export interface BoardPlan {
  /** The steady pen's schedule (always). */
  steady: BoardSchedule;
  /** The voice's schedule, once there is narration. */
  voice: BoardSchedule | null;
  /** Elements and connector keys the voice schedule may draw (the ones it has clips for). */
  voiced: Set<string>;
}

export function planBoard(input: ScheduleInput, pace: Pace = PACE): BoardPlan {
  const steady = scheduleBoard({ ...input, voiced: false }, pace);
  if (!input.voiced || input.narration.length === 0) return { steady, voice: null, voiced: new Set() };
  const voice = scheduleBoard(input, pace);
  const spoken = new Set(input.narration.map((clip) => clip.elementId));
  const voiced = new Set(spoken);
  for (const edge of voice.edges) {
    if (!spoken.has(edge.from) || !spoken.has(edge.to)) continue;
    voiced.add(edge.key);
    if (edge.labelId) voiced.add(edge.labelId);
  }
  return { steady, voice, voiced };
}

/** How far one element (or connector, `edge`) is drawn at `t`: the faster of the two clocks. */
export function progressOf(plan: BoardPlan, id: string, edge: boolean, t: BoardTimes, reduced = false, pace: Pace = PACE): number {
  const at = (schedule: BoardSchedule, ms: number) => {
    const item = edge ? schedule.edges.find((e) => e.key === id) : schedule.items.get(id);
    return reduced ? fadeAt(item, ms, pace) : progressAt(item, ms);
  };
  const steady = at(plan.steady, t.draw);
  if (!plan.voice || t.voice === null || !plan.voiced.has(id)) return steady;
  return Math.max(steady, at(plan.voice, t.voice));
}

/** The element being explained at `t`: the one the voice is on, else the one the pen is on. */
export function currentOf(plan: BoardPlan, narration: Pick<BoardClip, "elementId" | "durationMs">[], t: BoardTimes): string | null {
  if (plan.voice && t.voice !== null) return currentAt(plan.voice, narration, true, t.voice);
  return currentAt(plan.steady, [], false, t.draw);
}

/**
 * The steady clock (no voice): a stopwatch that can pause and restart. Plain data plus
 * functions of `now`, so the panel and the preview share it and tests need no timers.
 */
export interface SteadyClock {
  /** Wall time the stopwatch (re)started from, shifted by pauses. */
  origin: number;
  /** Set while paused: the board time it is paused at. */
  pausedAt: number | null;
}

export const startSteady = (now: number): SteadyClock => ({ origin: now, pausedAt: null });

export function steadyMs(clock: SteadyClock, now: number): number {
  return clock.pausedAt ?? Math.max(0, now - clock.origin);
}

export function toggleSteady(clock: SteadyClock, now: number): SteadyClock {
  if (clock.pausedAt === null) return { ...clock, pausedAt: steadyMs(clock, now) };
  return { origin: now - clock.pausedAt, pausedAt: null };
}

/** A steady clock showing `ms` (for scrubbing), paused or running. */
export const seekSteady = (ms: number, now: number, paused: boolean): SteadyClock =>
  paused ? { origin: now - ms, pausedAt: ms } : { origin: now - ms, pausedAt: null };
