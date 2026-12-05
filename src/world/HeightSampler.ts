/**
 * The single source of truth for ground height. The render mesh and the
 * physics collider both read from it so they always agree. Pure: no Three.js.
 *
 * Layers, in order: rolling hills + valley walls (noise) -> authored patches
 * -> trails flattened along their splines -> lake basin carved to below the
 * water line.
 */
import type { Config } from '../config';
import type { Level, LevelPath, Patch, PathSurface, Vec2 } from './levelTypes';
import { Noise2D, clamp, lerp, smoothstep } from './noise';
import { LakeShape } from './lakeShape';

type HeightConfig = Config['height'];

interface Segment {
  ax: number; az: number; bx: number; bz: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

interface PreparedPath {
  surface: PathSurface;
  halfWidth: number;
  reach: number;
  segments: Segment[];
  minX: number; maxX: number; minZ: number; maxZ: number;
}

export interface PathHit {
  /** Distance from the centreline. */
  distance: number;
  /** Nearest point on the centreline. */
  x: number;
  z: number;
  halfWidth: number;
  surface: PathSurface;
}

/** Sample a Catmull-Rom spline through the points at roughly `step` spacing. */
export function resampleSpline(points: Vec2[], step: number): Vec2[] {
  if (points.length < 2) return points.slice();
  const out: Vec2[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let s = 0; s < n; s++) {
      const t = s / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export class HeightSampler {
  readonly noise: Noise2D;
  readonly detail: Noise2D;
  readonly waterLevel: number | null;
  readonly lake: LakeShape | null;
  private patches: Patch[];
  private paths: PreparedPath[];
  private patchCentreHeights: number[];

  constructor(
    level: Pick<Level, 'terrain' | 'paths'>,
    private cfg: HeightConfig,
  ) {
    this.noise = new Noise2D(level.terrain.seed);
    this.detail = new Noise2D(level.terrain.seed + 101);
    this.patches = level.terrain.patches;
    const lk = level.terrain.lake;
    this.lake = lk ? new LakeShape(lk.outline, cfg.lakeOutlineStep, cfg.lakeShoreReach, cfg.lakeGridCell) : null;
    // A flatten levels to the ground as shaped by the patches before it.
    this.patchCentreHeights = [];
    this.patches.forEach((p, i) => this.patchCentreHeights.push(this.patchedHeight(p.center[0], p.center[1], i)));
    this.paths = level.paths.map((p) => this.preparePath(p));
    this.waterLevel = this.lake ? this.computeWaterLevel() : null;
  }

  private preparePath(path: LevelPath): PreparedPath {
    const pts = resampleSpline(path.points, this.cfg.pathSampleStep);
    const halfWidth = path.width / 2;
    const reach = halfWidth + this.cfg.pathBlend;
    const segments: Segment[] = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const s: Segment = {
        ax, az, bx, bz,
        minX: Math.min(ax, bx) - reach, maxX: Math.max(ax, bx) + reach,
        minZ: Math.min(az, bz) - reach, maxZ: Math.max(az, bz) + reach,
      };
      segments.push(s);
      minX = Math.min(minX, s.minX); maxX = Math.max(maxX, s.maxX);
      minZ = Math.min(minZ, s.minZ); maxZ = Math.max(maxZ, s.maxZ);
    }
    return { surface: path.surface ?? 'dirt', halfWidth, reach, segments, minX, maxX, minZ, maxZ };
  }

  /** Rolling hills plus the valley walls. */
  noiseHeight(x: number, z: number): number {
    const c = this.cfg;
    const n = this.noise;
    let h = n.fbm(x / c.hillScale, z / c.hillScale, 4) * c.hillAmp;
    h += this.detail.fbm(x / c.detailScale, z / c.detailScale, 3) * c.detailAmp;
    const r = Math.hypot(x, z);
    const bowl = smoothstep(c.bowlStart, c.bowlEnd, r);
    if (bowl > 0) {
      const wall = 0.55 + 0.45 * n.fbm(x / c.bowlNoiseScale + 40, z / c.bowlNoiseScale - 20, 3);
      const ridged = n.ridged(x / c.ridgedScale, z / c.ridgedScale, 4);
      h += bowl * (c.bowlAmp * wall + c.ridgedAmp * ridged * bowl);
    }
    return h;
  }

  /** Noise plus the first `upTo` authored patches (before trails and the lake). */
  private patchedHeight(x: number, z: number, upTo = this.patches.length): number {
    let h = this.noiseHeight(x, z);
    for (let i = 0; i < upTo; i++) {
      const p = this.patches[i];
      const d = Math.hypot(x - p.center[0], z - p.center[1]);
      if (d >= p.radius) continue;
      const w = 1 - smoothstep(0, 1, d / p.radius);
      if (p.kind === 'raise') {
        h += p.amount * w;
      } else {
        const target = p.height ?? this.patchCentreHeights[i];
        const inner = clamp(p.falloff ?? 0.5, 0.01, 0.99);
        const k = 1 - smoothstep(inner, 1, d / p.radius);
        h = lerp(h, target, k);
      }
    }
    return h;
  }

  /** Nearest path within reach, or null. */
  nearestPath(x: number, z: number): PathHit | null {
    let best: PathHit | null = null;
    for (const p of this.paths) {
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      for (const s of p.segments) {
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const len2 = dx * dx + dz * dz || 1e-6;
        const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
        const px = s.ax + dx * t;
        const pz = s.az + dz * t;
        const d = Math.hypot(x - px, z - pz);
        if (d < p.reach && (!best || d < best.distance)) {
          best = { distance: d, x: px, z: pz, halfWidth: p.halfWidth, surface: p.surface };
        }
      }
    }
    return best;
  }

  /** 0..1: how much of a path's surface this point is on (any path, any surface). */
  trailWeight(x: number, z: number): number {
    return this.pathCover(this.nearestPath(x, z));
  }

  /** 0..1 path cover for a hit from nearestPath, with that surface's painted edge. */
  pathCover(hit: PathHit | null): number {
    if (!hit) return 0;
    const e = this.cfg.pathEdge[hit.surface];
    return 1 - smoothstep(hit.halfWidth * e.inner, hit.halfWidth + e.outer, hit.distance);
  }

  private pathedHeight(x: number, z: number): number {
    let h = this.patchedHeight(x, z);
    const hit = this.nearestPath(x, z);
    if (hit) {
      const centre = this.patchedHeight(hit.x, hit.z);
      const w = 1 - smoothstep(hit.halfWidth, hit.halfWidth + this.cfg.pathBlend, hit.distance);
      h = lerp(h, centre, w);
      // A worn trail sits a little below its banks; roads are level.
      h -= this.cfg.pathDip[hit.surface] * (1 - smoothstep(0, hit.halfWidth, hit.distance));
    }
    return h;
  }

  private computeWaterLevel(): number {
    let lowest = Infinity;
    for (const [x, z] of this.lake!.loop) lowest = Math.min(lowest, this.pathedHeight(x, z));
    return lowest - this.cfg.lakeFreeboard;
  }

  /** Ground height at (x, z). Deterministic for a given level and config. */
  height(x: number, z: number): number {
    let h = this.pathedHeight(x, z);
    if (this.lake && this.waterLevel !== null) {
      const sd = this.lake.distance(x, z);
      if (sd < this.cfg.lakeShoreReach) {
        const wl = this.waterLevel;
        // Basin deepening toward the middle (by distance from the shore, so
        // coves and points keep their shape); gentle shore rising outside.
        let target: number;
        if (sd < 0) {
          const t = clamp(-sd / this.lake.innerReach, 0, 1);
          const wobble = this.detail.noise(x / 18, z / 18) * 0.35;
          target = wl - this.cfg.lakeShelf * Math.min(1, -sd / 3) - this.cfg.lakeDepth * (1 - (1 - t) * (1 - t)) + wobble * t;
        } else {
          target = wl + sd * this.cfg.shoreSlope;
        }
        // Fade the clamp out toward the edge of its reach, so ground that is
        // higher than the shore slope there does not end in a step.
        const fade = smoothstep(this.cfg.lakeShoreReach * this.cfg.lakeShoreFade, this.cfg.lakeShoreReach, sd);
        h = lerp(Math.min(h, target), h, fade);
      }
    }
    return h;
  }

  /** Unit normal via central differences. */
  normal(x: number, z: number, e = 1, out: [number, number, number] = [0, 1, 0]): [number, number, number] {
    const hl = this.height(x - e, z);
    const hr = this.height(x + e, z);
    const hd = this.height(x, z - e);
    const hu = this.height(x, z + e);
    const nx = hl - hr;
    const nz = hd - hu;
    const ny = 2 * e;
    const len = Math.hypot(nx, ny, nz);
    out[0] = nx / len;
    out[1] = ny / len;
    out[2] = nz / len;
    return out;
  }

  /** Depth of water above the ground (negative on dry land). */
  waterDepth(x: number, z: number): number {
    if (this.waterLevel === null) return -Infinity;
    return this.waterLevel - this.height(x, z);
  }
}
