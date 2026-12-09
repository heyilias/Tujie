// When each spoken line's motion plays, on the board's clock. A beat is one script segment's
// motion and the window it plays in:
// - with a voice, the time its explanation (its "say" clip) is spoken, on the voice's playhead;
// - without one, from the moment the steady pen has half drawn its element to the next beat.
// The lesson (the hook and the analogy) is written before the first beat. Pure (tests/motion.test.ts).
import type { BoardClip } from "@shared/board";
import type { Lesson, Motion, ScriptSegment } from "@shared/contracts";
import { clipStarts, type BoardSchedule, type BoardTimes } from "../board/timeline";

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

/** The shortest intro worth playing big (ms); a shorter gap before the first beat gets this. */
export const INTRO_MIN_MS = 2600;
/** A steady beat starts once its element is this far drawn (of the pen's draw time). */
const STEADY_LEAD = 0.5;

const motionOf = (segment: Pick<ScriptSegment, "element_id" | "motion">): Motion =>
  segment.motion && segment.motion.targets.length > 0 ? segment.motion : { action: "show", targets: [segment.element_id] };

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
}

export interface MotionPlan {
  /** Beats on the voice's playhead (null: no narration yet). */
  voice: Beat[] | null;
  /** Beats on the steady pen's clock (unvoiced answers only). */
  steady: Beat[];
  /** The lesson on the voice's clock, or on the steady clock without a voice; null without one. */
  intro: Intro | null;
}

const beatOf = (segment: BeatInput["script"][number], index: number, start: number, end: number): Beat => {
  const motion = motionOf(segment);
  return {
    index,
    action: motion.action,
    targets: [...motion.targets],
    label: motion.label?.trim() || null,
    note: segment.note,
    start,
    end: Math.max(start, end),
  };
};

export function planMotion(input: BeatInput): MotionPlan {
  const { script, narration, steady, voiced, lesson } = input;
  const hook = lesson?.hook?.trim() ?? "";
  let voice: Beat[] | null = null;
  let intro: Intro | null = null;
  if (voiced && narration.length > 0) {
    voice = segmentRuns(script, narration).map((run) =>
      beatOf(script[run.segment]!, run.segment, run.sayStart ?? run.start, run.sayEnd ?? run.end),
    );
    if (hook) {
      // Said before the first beat: big until the first segment's voice starts.
      const first = segmentRuns(script, narration)[0]?.start ?? 0;
      const end = first >= 1200 ? first : INTRO_MIN_MS;
      intro = { hook, analogy: lesson?.analogy?.trim() ?? "", end };
      // A beat that would play under the big intro waits for it to settle.
      voice = voice.map((b) => (b.start < end && b.end > end ? { ...b, start: end } : b)).filter((b) => b.end > end || b.start >= end);
    }
  } else if (hook) {
    // No voice: the pen does not wait, the hook is written straight into its compact line.
    intro = { hook, analogy: lesson?.analogy?.trim() ?? "", end: 0 };
  }

  const steadyBeats: Beat[] = [];
  if (!voiced) {
    const starts = script.map((segment) => {
      const item = steady.items.get(segment.element_id);
      return item ? item.start + item.duration * STEADY_LEAD : null;
    });
    script.forEach((segment, i) => {
      const start = starts[i];
      if (start === null || start === undefined) return;
      const later = starts.slice(i + 1).find((s): s is number => s !== null && s !== undefined && s > start);
      steadyBeats.push(beatOf(segment, i, start, later ?? Math.max(steady.end, start + 1400)));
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
