/**
 * A lake's shoreline: a closed, smoothed outline from authored control
 * points, with a signed distance field (negative inside, metres) cached on a
 * grid so ground-height queries stay cheap. Pure: no Three.js.
 */
import type { Vec2 } from './levelTypes';
import { clamp } from './noise';

/** Sample a closed Catmull-Rom loop through the points at roughly `step` spacing (no repeated end point). */
export function resampleClosedSpline(points: Vec2[], step: number): Vec2[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const segs = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

/** Exact signed distance to a closed polygon (negative inside). */
export function polygonSignedDistance(x: number, z: number, loop: Vec2[]): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, az] = loop[j];
    const [bx, bz] = loop[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9), 0, 1);
    best = Math.min(best, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  const d = Math.sqrt(best);
  return inside ? -d : d;
}

export class LakeShape {
  /** Smoothed shoreline, counter-clockwise or clockwise as authored. */
  readonly loop: Vec2[];
  /** Mean of the shoreline points. */
  readonly center: Vec2;
  /** Distance from the shore to the most interior point (sets the depth profile). */
  readonly innerReach: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  private grid: Float32Array;
  private nx: number;
  private nz: number;

  /**
   * @param margin distance beyond the shore the grid covers (queries further
   *   out are answered approximately, from the bounding box)
   * @param cell grid spacing in metres
   */
  constructor(outline: Vec2[], step: number, readonly margin: number, readonly cell: number) {
    this.loop = resampleClosedSpline(outline, step);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, sx = 0, sz = 0;
    for (const [x, z] of this.loop) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      sx += x;
      sz += z;
    }
    this.center = [sx / this.loop.length, sz / this.loop.length];
    this.minX = minX - margin;
    this.minZ = minZ - margin;
    this.maxX = maxX + margin;
    this.maxZ = maxZ + margin;
    this.nx = Math.ceil((this.maxX - this.minX) / cell) + 1;
    this.nz = Math.ceil((this.maxZ - this.minZ) / cell) + 1;
    this.grid = new Float32Array(this.nx * this.nz);
    let inner = 0;
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        const d = polygonSignedDistance(this.minX + i * cell, this.minZ + j * cell, this.loop);
        this.grid[j * this.nx + i] = d;
        inner = Math.max(inner, -d);
      }
    this.innerReach = Math.max(inner, cell);
  }

  /** Signed distance to the shore (negative on the water side), bilinear from the grid. */
  distance(x: number, z: number): number {
    const gx = (x - this.minX) / this.cell;
    const gz = (z - this.minZ) / this.cell;
    if (gx < 0 || gz < 0 || gx > this.nx - 1 || gz > this.nz - 1) {
      // Outside the grid: at least `margin` from the shore; grow with the box distance.
      const ox = Math.max(this.minX - x, 0, x - this.maxX);
      const oz = Math.max(this.minZ - z, 0, z - this.maxZ);
      return this.margin + Math.hypot(ox, oz);
    }
    const i = Math.min(Math.floor(gx), this.nx - 2);
    const j = Math.min(Math.floor(gz), this.nz - 2);
    const fx = gx - i;
    const fz = gz - j;
    const g = this.grid;
    const r0 = j * this.nx + i;
    const r1 = r0 + this.nx;
    const a = g[r0] + (g[r0 + 1] - g[r0]) * fx;
    const b = g[r1] + (g[r1 + 1] - g[r1]) * fx;
    return a + (b - a) * fz;
  }
}
