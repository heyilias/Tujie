// Easing for the board's motion. Every curve maps progress 0..1 to 0..1 (a spring may pass 1 by
// a hair and settles back), so a motion is a pure function of time: scrubbing, pausing and
// replaying the voice give the same frame for the same moment.

export const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** Progress of a window that starts at `from` and lasts `ms`, at time `t` (0 before, 1 after). */
export const span = (t: number, from: number, ms: number) => (ms <= 0 ? (t >= from ? 1 : 0) : clamp01((t - from) / ms));

export const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeInOutCubic = (x: number) => {
  const p = clamp01(x);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
};
export const easeOutQuad = (x: number) => 1 - (1 - clamp01(x)) * (1 - clamp01(x));

/** Damping ratio of the board's spring: a gentle settle, about 1 % past the mark at most. */
export const SPRING_DAMPING = 0.82;

/**
 * A damped spring's step response at `x` (0..1 of its duration): starts at 0 at rest, arrives
 * at about 1 by the end of the duration and is exactly 1 after it. With the default damping it
 * overshoots by about 1 %, never a bounce.
 */
export function spring(x: number, damping = SPRING_DAMPING): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Tuned so the motion is within 1 % of the mark by the end of its duration.
  const omega = 4.6 / damping;
  if (damping >= 1) return 1 - (1 + omega * x) * Math.exp(-omega * x);
  const wd = omega * Math.sqrt(1 - damping * damping);
  const decay = Math.exp(-damping * omega * x);
  const value = 1 - decay * (Math.cos(wd * x) + ((damping * omega) / wd) * Math.sin(wd * x));
  // Blend into exactly 1 over the last 10 % so nothing jumps when the spring ends.
  const tail = clamp01((x - 0.9) / 0.1);
  return value + (1 - value) * tail * tail;
}

export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
