// The motion of one beat at time t: a pure function from (beat, t) to what every part of the
// drawing looks like, in geometry-free terms (how dim the rest is, how far a pulse has
// travelled, how far a callout has slid out). The layer (layer.ts) turns this into transforms,
// opacity and stroke-dashoffset on the real drawing. Rules, after 3Blue1Brown and Kurzgesagt:
// - one action per spoken line, entering in 250-600 ms, held while the line is said, easing
//   back out in its last moments, so the next line starts from a calm drawing;
// - parts of one action are staggered by 60-90 ms, and at most two move strongly at once;
// - springs settle gently (about 1 % overshoot), never bounce;
// - reduced motion: the same moments, but fades only (no travel, scale or slide).
import { clamp01, easeInOutCubic, easeOutCubic, span, spring } from "./ease";
import type { Beat, MotionAction } from "./beats";

/** Durations (ms). */
export const MOTION = {
  /** A beat starts this long after its line does (the word lands first). */
  lead: 60,
  stagger: 80,
  dimIn: 420,
  scaleIn: 500,
  glowIn: 380,
  travel: 600,
  arrive: 360,
  slide: 450,
  leader: 280,
  compare: 560,
  count: 600,
  trace: 600,
  pulse: 640,
  pulses: 2,
  morph: 600,
  /** The beat eases back out over its last moments (at most this long, a third of a short beat). */
  out: 340,
} as const;

/** How far the rest of the drawing fades while an action plays (its opacity). */
export const REST_OPACITY: Record<MotionAction, number> = {
  show: 1,
  focus: 0.35,
  flow: 0.55,
  callout: 0.6,
  transform: 0.5,
  compare: 0.35,
  count: 1,
  trace: 0.55,
};

export const FOCUS_SCALE = 1.04;

export interface TargetFx {
  /** 1 = at rest. */
  scale: number;
  /** 0..1: the soft gradient halo. */
  glow: number;
}

export interface MotionFrame {
  action: MotionAction;
  beat: number;
  /** Opacity of everything not in the action (1 = at rest). */
  rest: number;
  targets: Map<string, TargetFx>;
  /** A pulse travelling targets[0] → targets[1] along their connector. */
  comet: { from: string; to: string; along: number; opacity: number } | null;
  callout: { target: string; label: string; leader: number; reveal: number; slide: number } | null;
  /** The two targets drawn together (0 in place, 1 side by side), the difference between them. */
  compare: { a: string; b: string; label: string | null; together: number; reveal: number } | null;
  count: { target: string; p: number } | null;
  /** An outline drawn on (0..1), then its key point pulsing (phase 0..1, null when not pulsing). */
  trace: { target: string; draw: number; opacity: number; pulse: number | null; dot: number } | null;
  /** targets[0] carried onto targets[1]: 0 at A, 1 at B. */
  morph: { from: string; to: string; p: number; opacity: number } | null;
  /** How many parts are in strong motion (travel, slide, scale) now: never more than 2. */
  strong: number;
}

/** The beat's envelope: 1 while it holds, easing to 0 over its last moments. */
function outOf(beat: Beat, t: number): number {
  const length = beat.end - beat.start;
  const out = Math.min(MOTION.out, length / 3);
  return 1 - easeInOutCubic(span(t, beat.end - out, out));
}

const moving = (p: number) => p > 0.02 && p < 0.98;

/** The frame of `beat` at `t` (board ms), or null outside its window. */
export function motionAt(beat: Beat, t: number, reduced = false): MotionFrame | null {
  if (t < beat.start || t >= beat.end) return null;
  const a = t - beat.start - MOTION.lead;
  const out = outOf(beat, t);
  const [first, second] = beat.targets;
  const frame: MotionFrame = {
    action: beat.action,
    beat: beat.index,
    rest: 1,
    targets: new Map(),
    comet: null,
    callout: null,
    compare: null,
    count: null,
    trace: null,
    morph: null,
    strong: 0,
  };
  const dim = easeInOutCubic(span(a, 0, MOTION.dimIn)) * out;
  frame.rest = 1 - (1 - REST_OPACITY[beat.action]) * dim;
  /** Scale up gently on a spring (none with reduced motion). */
  const lift = (from: number, amount = FOCUS_SCALE - 1) => {
    const p = spring(span(a, from, MOTION.scaleIn));
    return reduced ? 1 : 1 + amount * p * out;
  };
  const glowAt = (from: number) => easeOutCubic(span(a, from, MOTION.glowIn)) * out;
  const label = beat.label ?? (beat.note.trim() || null);

  switch (beat.action) {
    case "show": {
      // Drawn by the pen; the voice's arrival is marked by a soft halo that rises and fades.
      const rise = easeOutCubic(span(a, 0, MOTION.glowIn));
      const fall = 1 - easeInOutCubic(span(a, MOTION.glowIn + 500, 600));
      for (const id of beat.targets) frame.targets.set(id, { scale: 1, glow: rise * fall * out * 0.8 });
      break;
    }
    case "focus": {
      // The targets lift as one move, staggered a little.
      beat.targets.forEach((id, i) => frame.targets.set(id, { scale: lift(i * MOTION.stagger), glow: glowAt(i * MOTION.stagger) }));
      if (!reduced && moving(spring(span(a, 0, MOTION.scaleIn + MOTION.stagger * (beat.targets.length - 1))))) frame.strong += 1;
      break;
    }
    case "flow": {
      if (!first) break;
      const to = second ?? first;
      const along = easeInOutCubic(span(a, 100, MOTION.travel));
      const arrived = easeOutCubic(span(a, 100 + MOTION.travel, MOTION.arrive)) * out;
      frame.targets.set(first, { scale: 1, glow: glowAt(0) * 0.55 });
      if (to !== first) frame.targets.set(to, { scale: reduced ? 1 : 1 + (FOCUS_SCALE - 1) * spring(span(a, 100 + MOTION.travel, MOTION.scaleIn)) * out, glow: arrived });
      if (!reduced && to !== first) {
        const opacity = easeOutCubic(span(a, 60, 120)) * (1 - easeOutCubic(span(a, 100 + MOTION.travel, 260)));
        if (opacity > 0) frame.comet = { from: first, to, along, opacity };
        if (moving(along)) frame.strong += 1;
        else if (moving(spring(span(a, 100 + MOTION.travel, MOTION.scaleIn)))) frame.strong += 1;
      }
      break;
    }
    case "callout": {
      if (!first) break;
      frame.targets.set(first, { scale: 1, glow: glowAt(0) * 0.8 });
      if (!label) break;
      const leader = easeOutCubic(span(a, 0, MOTION.leader)) * out;
      const slide = reduced ? 1 : spring(span(a, MOTION.stagger, MOTION.slide));
      const reveal = easeOutCubic(span(a, MOTION.stagger, MOTION.glowIn)) * out;
      if (moving(slide)) frame.strong += 1;
      frame.callout = { target: first, label, leader: reduced ? (reveal > 0 ? 1 : 0) : leader, reveal, slide };
      break;
    }
    case "compare": {
      if (!first || !second) {
        if (first) frame.targets.set(first, { scale: 1, glow: glowAt(0) });
        break;
      }
      const together = reduced ? 0 : spring(span(a, 0, MOTION.compare)) * out;
      // Both slide as one move (one strong motion), the label follows.
      if (moving(together) && !reduced) frame.strong += 1;
      frame.targets.set(first, { scale: 1, glow: glowAt(0) });
      frame.targets.set(second, { scale: 1, glow: glowAt(MOTION.stagger) });
      const reveal = easeOutCubic(span(a, MOTION.compare * 0.5, MOTION.glowIn)) * out;
      frame.compare = { a: first, b: second, label: beat.label, together, reveal };
      break;
    }
    case "count": {
      if (!first) break;
      frame.targets.set(first, { scale: lift(0, 0.03), glow: glowAt(0) });
      const p = reduced ? 1 : easeOutCubic(span(a, 0, MOTION.count));
      if (moving(p)) frame.strong += 1;
      frame.count = { target: first, p };
      break;
    }
    case "trace": {
      if (!first) break;
      frame.targets.set(first, { scale: 1, glow: glowAt(0) * 0.5 });
      const draw = reduced ? 1 : easeInOutCubic(span(a, 0, MOTION.trace));
      const opacity = (reduced ? easeOutCubic(span(a, 0, MOTION.glowIn)) : 1) * out;
      const after = a - MOTION.trace;
      const pulsing = !reduced && after >= 0 && after < MOTION.pulse * MOTION.pulses;
      const dot = easeOutCubic(span(after, 0, 200)) * out;
      if (moving(draw)) frame.strong += 1;
      frame.trace = { target: first, draw, opacity, pulse: pulsing ? (after % MOTION.pulse) / MOTION.pulse : null, dot: reduced ? opacity : dot };
      break;
    }
    case "transform": {
      if (!first) break;
      const to = second ?? first;
      const p = reduced ? 0 : easeInOutCubic(span(a, 0, MOTION.morph));
      const arrived = easeOutCubic(span(a, reduced ? 0 : MOTION.morph * 0.6, MOTION.glowIn)) * out;
      frame.targets.set(to, { scale: 1, glow: arrived });
      if (!reduced && to !== first) {
        // The ghost of A leaves at full strength and fades as it lands on B.
        const opacity = clamp01(1 - p * p) * easeOutCubic(span(a, 0, 120));
        if (opacity > 0.01) frame.morph = { from: first, to, p, opacity };
        if (moving(p)) frame.strong += 1;
      }
      break;
    }
  }
  return frame;
}

/** The frame at `t` across a whole narration's beats (the one whose window holds `t`). */
export function frameAt(beats: Beat[], t: number, reduced = false): MotionFrame | null {
  for (let i = beats.length - 1; i >= 0; i -= 1) {
    const beat = beats[i]!;
    if (t >= beat.start && t < beat.end) return motionAt(beat, t, reduced);
  }
  return null;
}
