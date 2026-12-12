// When each spoken line's motion plays, on the board's clock. A beat is one script segment's
// motion and the window it plays in:
// - with a voice, from the first word of its part (the source words read, then its explanation)
//   to the end of its explanation, on the voice's playhead;
// - without one, from the moment the steady pen has half drawn its element to the next beat.
// The lesson (the hook and the analogy) is written before the first beat. Pure (tests/motion.test.ts).
import type { BoardClip } from "@shared/board";
import type { Lesson, Motion, ScriptSegment, Spec } from "@shared/contracts";
import { clipStarts, scheduleBoard, type BoardSchedule, type BoardTimes } from "../board/timeline";

export type MotionAction = Motion["action"];

export interface Beat {
  /** The segment's index in the script. */
  index: number;
  action: MotionAction;
  targets: string[];
  label: string | null;
  /** The segment's note (a callout without a label shows it). */
  note: string;
  start: number;
  end: number;
}

/** The lesson's window: the hook is written from 0, it settles at `end`. */
export interface Intro {
  hook: string;
  analogy: string;
  /** When the intro settles into its compact line (0: no big intro, only the compact line). */
  end: number;
}

/**
 * How long the big intro plays (ms), on the steady pen's clock from the moment the drawing
 * arrives: the hook is shown, not spoken, so it never waits for the voice.
 */
export const INTRO_MS = 2600;
/** A steady beat starts once its element is this far drawn (of the pen's draw time). */
const STEADY_LEAD = 0.5;
/** Without a voice, beats pushed back by the intro follow each other this far apart (ms). */
const STEADY_GAP = 950;

/**
 * A segment's motion: a missing one (absent or null) is a show of its element, and so is one
 * that names an element the drawing does not have (`known`), so a bad cue is skipped.
 */
const motionOf = (segment: Pick<ScriptSegment, "element_id" | "motion">, known?: Set<string>): Motion => {
  const motion = segment.motion;
  const targets = Array.isArray(motion?.targets) ? motion.targets.filter((id) => typeof id === "string") : [];
  if (!motion || targets.length === 0 || (known && targets.some((id) => !known.has(id)))) return { action: "show", targets: [segment.element_id] };
  return motion;
};

/**
 * A usable cue: it names at least one target, and only elements the drawing has. A "show" is
 * not one: it only marks the voice's arrival with a halo that fades within a second, so on screen
 * the line plays nothing (live, the narrator sends it for about half the lines).
 */
const usable = (motion: Motion | null | undefined, known?: Set<string>): boolean => {
  if (!motion || !Array.isArray(motion.targets) || motion.action === "show") return false;
  const targets = motion.targets.filter((id) => typeof id === "string");
  return targets.length > 0 && !(known && targets.some((id) => !known.has(id)));
};

/** The drawn arrows of a spec's body, as "source->target" (a flow's or a concept map's edges). */
export function specEdges(body: unknown): Set<string> {
  const edges = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") {
      const { source, target } = value as { source?: unknown; target?: unknown };
      if (typeof source === "string" && typeof target === "string") edges.add(`${source}->${target}`);
      Object.values(value).forEach(visit);
    }
  };
  visit(body);
  return edges;
}

/**
 * Every line moves something, even before (or without) the narrator's cues: a line with no
 * usable motion (none, a bad one, or a mere "show") gets one from the drawing itself.
 * - an arrow joins it to the previous line's element: a comet runs along that arrow (flow);
 * - a formula's part with a note: the note slides out beside it (callout);
 * - anything else: it lifts and glows (focus).
 */
export function withDefaultMotions<T extends Pick<ScriptSegment, "element_id" | "motion" | "note">>(
  script: T[],
  drawing: { type?: string; edges?: Set<string>; known?: Set<string> },
): T[] {
  const { type, edges, known } = drawing;
  return script.map((segment, i) => {
    if (usable(segment.motion, known)) return segment;
    const id = segment.element_id;
    if (known && !known.has(id)) return segment;
    const prev = i > 0 ? script[i - 1]!.element_id : null;
    let motion: Motion;
    if (prev && prev !== id && edges && (edges.has(`${prev}->${id}`) || edges.has(`${id}->${prev}`))) {
      motion = { action: "flow", targets: [prev, id] };
    } else if (type === "formula" && typeof segment.note === "string" && segment.note.trim()) {
      motion = { action: "callout", targets: [id] };
    } else {
      motion = { action: "focus", targets: [id] };
    }
    return { ...segment, motion };
  });
}

/**
 * The runs of the narration: consecutive clips of one element, each matched to the next script
 * segment of that element in order. A run no segment claims (a lesson clip) is left out.
 */
export function segmentRuns(
  script: Pick<ScriptSegment, "element_id">[],
  narration: Pick<BoardClip, "elementId" | "durationMs" | "part">[],
): { segment: number; start: number; end: number; sayStart: number | null; sayEnd: number | null }[] {
  const starts = clipStarts(narration);
  const runs: { segment: number; start: number; end: number; sayStart: number | null; sayEnd: number | null }[] = [];
  let next = 0;
  let i = 0;
  while (i < narration.length) {
    const id = narration[i]!.elementId;
    let j = i;
    let sayStart: number | null = null;
    let sayEnd: number | null = null;
    // One segment: its read clip(s), then its explanation; a second explanation of the same element
    // (the next line is about it too) starts the next run.
    while (j < narration.length && narration[j]!.elementId === id && sayEnd === null) {
      const clip = narration[j]!;
      if (clip.part !== "read") {
        sayStart ??= starts[j]!;
        sayEnd = starts[j]! + Math.max(0, clip.durationMs);
      }
      j += 1;
    }
    const segment = script.findIndex((s, k) => k >= next && s.element_id === id);
    if (segment >= 0) {
      const last = narration[j - 1]!;
      runs.push({ segment, start: starts[i]!, end: starts[j - 1]! + Math.max(0, last.durationMs), sayStart, sayEnd });
      next = segment + 1;
    }
    i = j;
  }
  return runs;
}

export interface BeatInput {
  script: Pick<ScriptSegment, "element_id" | "motion" | "note">[];
  narration: Pick<BoardClip, "elementId" | "durationMs" | "part">[];
  /** The steady pen's schedule (beats without a voice follow it). */
  steady: Pick<BoardSchedule, "items" | "end">;
  /** The voice conducts this answer. */
  voiced: boolean;
  lesson?: Lesson | null;
  /** The drawing's element ids: a motion naming any other is skipped (a show instead). */
  known?: Set<string>;
  /** The drawing's type and arrows, for the default motion of a line without a cue. */
  type?: string;
  edges?: Set<string>;
  /** The hook was already shown (and said) while the drawing was built: no big intro again. */
  heard?: boolean;
}

export interface MotionPlan {
  /** Beats on the voice's playhead (null: no narration yet). */
  voice: Beat[] | null;
  /** Beats on the steady pen's clock (unvoiced answers only). */
  steady: Beat[];
  /** The lesson, on the steady pen's clock (it is shown, not said); null without one. */
  intro: Intro | null;
}

const beatOf = (segment: BeatInput["script"][number], index: number, start: number, end: number, known?: Set<string>): Beat => {
  const motion = motionOf(segment, known);
  return {
    index,
    action: motion.action,
    targets: [...motion.targets],
    label: (typeof motion.label === "string" && motion.label.trim()) || null,
    note: segment.note,
    start,
    end: Math.max(start, end),
  };
};

export function planMotion(input: BeatInput): MotionPlan {
  const { narration, steady, voiced, lesson, known } = input;
  const script = withDefaultMotions(input.script, { type: input.type, edges: input.edges, known });
  const hook = typeof lesson?.hook === "string" ? lesson.hook.trim() : "";
  const analogy = typeof lesson?.analogy === "string" ? lesson.analogy.trim() : "";
  // Written on as the drawing arrives, big for a moment, then settled into its compact line.
  const intro: Intro | null = hook ? { hook, analogy, end: input.heard ? 0 : INTRO_MS } : null;
  let voice: Beat[] | null = null;
  if (voiced && narration.length > 0) {
    voice = segmentRuns(script, narration).map((run) =>
      beatOf(script[run.segment]!, run.segment, run.start, run.sayEnd ?? run.end, known),
    );
  }

  const steadyBeats: Beat[] = [];
  if (!voiced) {
    // The pen's beats wait for the intro to settle (the drawing behind it is faded).
    // Beats it pushes back follow each other at least STEADY_GAP apart.
    let at = intro ? intro.end - STEADY_GAP : -Infinity;
    const starts = script.map((segment) => {
      const item = steady.items.get(segment.element_id);
      if (!item) return null;
      at = Math.max(at + STEADY_GAP, item.start + item.duration * STEADY_LEAD);
      return at;
    });
    script.forEach((segment, i) => {
      const start = starts[i];
      if (start === null || start === undefined) return;
      const later = starts.slice(i + 1).find((s): s is number => s !== null && s !== undefined && s > start);
      steadyBeats.push(beatOf(segment, i, start, later ?? Math.max(steady.end, start + 1400), known));
    });
  }
  return { voice, steady: steadyBeats, intro };
}

/**
 * The beats and the time they are read at, for the board's times now: the voice's once it
 * plays, else the steady pen's (an answer still waiting for its voice plays no beats).
 */
export function beatClock(plan: MotionPlan, t: BoardTimes, voiced: boolean): { beats: Beat[]; ms: number } | null {
  if (plan.voice && t.voice !== null) return { beats: plan.voice, ms: t.voice };
  if (!voiced) return { beats: plan.steady, ms: t.draw };
  return null;
}

/**
 * How long the steady pen runs for a drawing: its last stroke, or later if the lesson and the
 * lines' motions (without a voice) need the time. The panel stops the steady clock here.
 */
export function steadyEnd(
  spec: Pick<Spec, "elements" | "type" | "body">,
  script: BeatInput["script"],
  lesson?: Lesson | null,
): number {
  const schedule = scheduleBoard({ spec, script, narration: [], voiced: false });
  // Nothing to play but the pen: it ends with its last stroke, as always.
  if (!(typeof lesson?.hook === "string" && lesson.hook.trim()) && script.every((s) => !s.motion || s.motion.action === "show")) return schedule.end;
  const plan = planMotion({ script, narration: [], steady: schedule, voiced: false, lesson, known: new Set(spec.elements.map((e) => e.id)) });
  return Math.max(schedule.end, plan.intro?.end ?? 0, ...plan.steady.map((b) => b.end));
}
