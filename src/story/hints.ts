/**
 * Hints: where a scene wants the player to go or to look, shown in the world
 * (a soft beacon at the place, motes drifting along the way there) and, when
 * the place is out of view, as a pointer at the edge of the screen. The
 * maths here is pure (no Three.js, no DOM); src/story/HintMarker.ts and
 * src/ui/HintPointer.ts draw it.
 */
import type { Vec2 } from './pathProgress';

export interface SceneHint {
  /**
   * 'walk': go there (beacon, motes, pointer). 'look': look there (the pointer only). 'spot': something close by
   * to go to or use (indoors, on a deck): a small glow at it with motes circling, and the pointer.
   */
  kind: 'walk' | 'look' | 'spot';
  /** The place: x, height above the ground (or the water) there, z. */
  at: [number, number, number];
  /** For a walk: the way there (x, z points, ending at or near `at`), shown by motes drifting along it. */
  route?: Vec2[];
  /** For a walk: the motes float over a floor this high above the ground (a deck), m. */
  routeUp?: number;
}

export interface EdgePointer {
  /** The place is in view (inside the margin): no pointer. */
  inView: boolean;
  /** Where the pointer sits, in normalized device coordinates (-1..1, y up). */
  x: number;
  y: number;
  /** The way it points (radians, 0 = right, counterclockwise). */
  angle: number;
}

/**
 * Where to put an edge pointer for a place at (cx, cy, cz) in camera space (x right, y up, looking down -z),
 * with the view's half-angle tangents `tanX`, `tanY`. The pointer sits on an ellipse `margin` in from the edges
 * (in NDC), toward the place; a place behind the camera points to the side it is on (right if dead behind).
 */
export function edgePointer(cx: number, cy: number, cz: number, tanX: number, tanY: number, margin: number): EdgePointer {
  const r = 1 - margin;
  let vx: number, vy: number;
  if (cz < 0) {
    vx = cx / -cz / tanX;
    vy = cy / -cz / tanY;
    if (Math.abs(vx) <= r && Math.abs(vy) <= r) return { inView: true, x: vx, y: vy, angle: Math.atan2(vy, vx) };
  } else {
    // Behind: turn toward the side it is on; up or down only a little.
    vx = Math.abs(cx) < 1e-6 ? 1 : cx;
    vy = cy * 0.25;
    const l = Math.hypot(vx, vy);
    vx /= l;
    vy /= l;
  }
  const k = Math.max(Math.abs(vx), Math.abs(vy)) / r;
  return { inView: false, x: vx / k, y: vy / k, angle: Math.atan2(vy, vx) };
}

/** 0 inside `near` m of the place, rising to 1 by `near + fade` m (a hint fades as the player arrives). */
export function arriveFade(distance: number, near: number, fade: number): number {
  const t = Math.min(1, Math.max(0, (distance - near) / Math.max(fade, 1e-6)));
  return t * t * (3 - 2 * t);
}

/**
 * Mote `i` drifting along a route `length` m long at time `t` (s): `spacing` m apart, at `speed` m/s, looping.
 * Returns how far along it is (m) and how much it shows (fading in and out over `ends` m at either end).
 */
export function mote(i: number, t: number, length: number, spacing: number, speed: number, ends: number): { s: number; alpha: number } {
  if (length <= 0) return { s: 0, alpha: 0 };
  const s = (((t * speed + i * spacing) % length) + length) % length;
  const e = Math.max(ends, 1e-6);
  const alpha = Math.min(1, s / e, (length - s) / e);
  return { s, alpha: Math.max(0, alpha) };
}

/** How many motes fill a route: one every `spacing` m, at most `max`. */
export function moteCount(length: number, spacing: number, max: number): number {
  return Math.max(0, Math.min(max, Math.floor(length / Math.max(spacing, 1e-6))));
}
