/**
 * Geometry of fire shapes: signed distance (negative inside), bounds,
 * centroid and size. Pure: no Three.js.
 */
import type { FireShape, Vec2 } from './fireTypes';

export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** Signed distance from (x, z) to the shape's outline: negative inside. */
export function shapeDistance(s: FireShape, x: number, z: number): number {
  if (s.kind === 'circle') return Math.hypot(x - s.center[0], z - s.center[1]) - s.radius;
  const p = s.points;
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[j];
    const [bx, bz] = p[i];
    if (bz > z !== az > z && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
    const ex = bx - ax, ez = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const d = Math.hypot(x - (ax + ex * t), z - (az + ez * t));
    if (d < best) best = d;
  }
  return inside ? -best : best;
}

export function shapeBounds(s: FireShape, grow = 0): Bounds {
  if (s.kind === 'circle') {
    const r = s.radius + grow;
    return { minX: s.center[0] - r, minZ: s.center[1] - r, maxX: s.center[0] + r, maxZ: s.center[1] + r };
  }
  const b = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const [x, z] of s.points) {
    b.minX = Math.min(b.minX, x - grow);
    b.maxX = Math.max(b.maxX, x + grow);
    b.minZ = Math.min(b.minZ, z - grow);
    b.maxZ = Math.max(b.maxZ, z + grow);
  }
  return b;
}

/** Area-weighted centroid. */
export function shapeCentroid(s: FireShape): Vec2 {
  if (s.kind === 'circle') return [s.center[0], s.center[1]];
  const p = s.points;
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const cross = p[j][0] * p[i][1] - p[i][0] * p[j][1];
    a += cross;
    cx += (p[j][0] + p[i][0]) * cross;
    cz += (p[j][1] + p[i][1]) * cross;
  }
  if (Math.abs(a) < 1e-9) {
    const n = p.length;
    return [p.reduce((s, q) => s + q[0], 0) / n, p.reduce((s, q) => s + q[1], 0) / n];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

/** Ground area in m². */
export function shapeArea(s: FireShape): number {
  if (s.kind === 'circle') return Math.PI * s.radius * s.radius;
  const p = s.points;
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(a) / 2;
}

/** Radius of a circle with the same area (a size for smoke and glow). */
export function shapeRadius(s: FireShape): number {
  return Math.sqrt(shapeArea(s) / Math.PI);
}

export function boundsOverlap(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}
