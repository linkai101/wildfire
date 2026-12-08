/**
 * Smoothing a laid hose's path. Pure: no Three.js.
 */
import type { P2 } from './hoseLay';

/**
 * A path through `pts` (x, z on the ground), smoothed as a Catmull-Rom curve
 * through every point and resampled about every `step` m, so a tube laid
 * along it bends instead of kinking and can follow the ground between points.
 */
export function smoothResample(pts: readonly P2[], step: number): P2[] {
  if (pts.length < 2) return pts.map(([x, z]) => [x, z]);
  const out: P2[] = [[pts[0][0], pts[0][1]]];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 1; j <= n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}
