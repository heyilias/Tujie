// Points and polylines in the overlay's px: where a pulse is along a connector, and the key
// point of a curve. Pure (tests/motion.test.ts).
import { lerp } from "./ease";

export interface Pt {
  x: number;
  y: number;
}

/** A polyline with its cumulative lengths, for "the point `along` of the way". */
export interface Track {
  points: Pt[];
  lengths: number[];
  total: number;
}

export function trackOf(points: Pt[]): Track {
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) lengths.push(lengths[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
  return { points, lengths, total: lengths[lengths.length - 1] ?? 0 };
}

/** The point `along` (0..1) of the way down a track. */
export function pointAlong(track: Track, along: number): Pt {
  const { points, lengths, total } = track;
  if (points.length === 0) return { x: 0, y: 0 };
  const want = Math.max(0, Math.min(1, along)) * total;
  for (let i = 1; i < points.length; i += 1) {
    if (lengths[i]! >= want) {
      const seg = lengths[i]! - lengths[i - 1]! || 1;
      const p = (want - lengths[i - 1]!) / seg;
      return { x: lerp(points[i - 1]!.x, points[i]!.x, p), y: lerp(points[i - 1]!.y, points[i]!.y, p) };
    }
  }
  return points[points.length - 1]!;
}

/** The point of a curve farthest from the chord between its ends: a curve's knee or its dip. */
export function kneeOf(points: Pt[]): Pt {
  if (points.length < 3) return points[points.length - 1] ?? { x: 0, y: 0 };
  const a = points[0]!;
  const b = points[points.length - 1]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let best = b;
  let far = -1;
  for (const p of points) {
    const d = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
    if (d > far) {
      far = d;
      best = p;
    }
  }
  return far < 6 ? b : best;
}
