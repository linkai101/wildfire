/**
 * Polylines for story logic: how far along a path or a route the player is.
 * Pure: no Three.js.
 */
export type Vec2 = [number, number];

/** A polyline measured by arc length. */
export class PathTrack {
  /** Arc length at each point. */
  readonly s: number[];
  readonly length: number;

  constructor(
    readonly points: Vec2[],
    /** How wide the path is drawn (m), when it is a level path. */
    readonly width = 0,
  ) {
    if (points.length < 2) throw new Error('PathTrack needs at least two points');
    this.s = [0];
    for (let i = 1; i < points.length; i++) this.s.push(this.s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    this.length = this.s[this.s.length - 1];
  }

  /** The nearest point on the path to (x, z): its arc length `s` and the distance `d` to it. */
  project(x: number, z: number): { s: number; d: number } {
    const p = this.points;
    let best = Infinity, bestS = 0;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      const ux = bx - ax, uz = bz - az;
      const len2 = ux * ux + uz * uz;
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / len2)) : 0;
      const dx = ax + ux * t - x, dz = az + uz * t - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        bestS = this.s[i] + t * (this.s[i + 1] - this.s[i]);
      }
    }
    return { s: bestS, d: Math.sqrt(best) };
  }

  /** The nearest point on the stretch of path from arc length `from` to `to` (clamped to the path). */
  projectBetween(x: number, z: number, from: number, to: number): { s: number; d: number } {
    const S = this.s, p = this.points;
    let best = Infinity, bestS = Math.max(0, from);
    for (let i = 0; i < p.length - 1; i++) {
      if (S[i + 1] < from || S[i] > to) continue;
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      const ux = bx - ax, uz = bz - az;
      const len2 = ux * ux + uz * uz;
      // Only the part of the segment inside [from, to]: a segment past `to` that touches it is not projected onto whole.
      const span = S[i + 1] - S[i];
      const t0 = span > 0 ? Math.max(0, (from - S[i]) / span) : 0, t1 = span > 0 ? Math.min(1, (to - S[i]) / span) : 0;
      const t = len2 > 0 ? Math.min(t1, Math.max(t0, ((x - ax) * ux + (z - az) * uz) / len2)) : 0;
      const dx = ax + ux * t - x, dz = az + uz * t - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        bestS = S[i] + t * (S[i + 1] - S[i]);
      }
    }
    return { s: Math.min(Math.max(bestS, from), to), d: Math.sqrt(best) };
  }

  /** The point at arc length `s` (clamped to the path) and the way the path runs there (radians, 0 = +Z). */
  at(s: number): { x: number; z: number; heading: number } {
    const S = this.s;
    s = Math.min(this.length, Math.max(0, s));
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (S[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = this.points[lo], b = this.points[hi];
    const seg = S[hi] - S[lo];
    const t = seg > 0 ? (s - S[lo]) / seg : 0;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, heading: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }

  /** The points from arc length `from` to `to` (either way round), every `step` m, ends included. */
  slice(from: number, to: number, step: number): Vec2[] {
    const n = Math.max(1, Math.ceil(Math.abs(to - from) / step));
    const out: Vec2[] = [];
    for (let i = 0; i <= n; i++) {
      const q = this.at(from + ((to - from) * i) / n);
      out.push([q.x, q.z]);
    }
    return out;
  }
}
