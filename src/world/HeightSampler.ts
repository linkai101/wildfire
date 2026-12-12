/**
 * The single source of truth for ground height. The render mesh and the
 * physics collider both read from it so they always agree. Pure: no Three.js.
 *
 * Layers, in order: rolling hills + valley walls (noise) -> authored patches
 * -> trails flattened along their splines (roads with `smooth` follow an
 * evened-out long profile) -> lake basin carved to below the water line.
 * The lake has dropped: the authored outline is its old shore (the high-water
 * line), and a dried bed runs from it down to the water.
 *
 * The valley walls rise beyond the valley floor: the world's maps
 * (worldDef.ts) or, for a lone level, its own square, plus `basinMargin`.
 */
import type { Config } from '../config';
import type { Level, LevelPath, Patch, PathSurface, Rect, Vec2 } from './levelTypes';
import { playableRect, rectDistance } from './levelTypes';
import { Noise2D, clamp, lerp, smoothstep } from './noise';
import { LakeShape } from './lakeShape';

type HeightConfig = Config['height'];

interface Segment {
  ax: number; az: number; bx: number; bz: number;
  /** Centreline ground height at a and b, for paths with a smoothed profile. */
  ya: number; yb: number;
  /** Bank blend at a and b: wider where the smoothed profile cuts or fills more. */
  ba: number; bb: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

interface PreparedPath {
  surface: PathSurface;
  /** Half the width, sidewalks included. */
  halfWidth: number;
  /** Has sidewalks (a curb is its drawn edge; otherwise a shoulder). */
  curbed: boolean;
  /** Widest reach of any segment (centreline to where the banks meet the land). */
  reach: number;
  /** Has a smoothed long profile (Segment.ya/yb). */
  profiled: boolean;
  /** Drawn as a mesh (Roads.ts: an unpaved road with a `look`), not painted into the ground. */
  drawn: boolean;
  /** Square-ended (a parking lot, or a pad: `markings: false`): past its first and last points it reaches no further, as a box would, not round as a road's end does. */
  square: boolean;
  segments: Segment[];
  minX: number; maxX: number; minZ: number; maxZ: number;
}

/** The nearest path found while working the paths in (for the worn-trail dip). */
interface NearestOut {
  d: number;
  halfWidth: number;
  surface: PathSurface;
  drawn: boolean;
}
const _nearest: NearestOut = { d: Infinity, halfWidth: 0, surface: 'dirt', drawn: false };

export interface PathHit {
  /** Distance from the centreline. */
  distance: number;
  /** Nearest point on the centreline. */
  x: number;
  z: number;
  halfWidth: number;
  surface: PathSurface;
  /** Blend distance beyond the edge (pathBlend, or for smoothed roads roadBankBlend widened by the cut). */
  blend: number;
  /** Centreline ground height, when the path has a smoothed profile. */
  y?: number;
  /** Drawn as a mesh (an unpaved road with a `look`), so the ground is not painted with it. */
  drawn: boolean;
}

/**
 * Distance from (x, z) to a path's segment `i`, as "distance from the centreline" (the edge is at
 * `halfWidth`), and the nearest point's parameter `t` (0..1). A square-ended path, past the line
 * across its first or last point, measures as a box from that end line, whichever segment asks: it
 * stops there rather than reaching on round in a half-disc.
 */
function segmentDistance(p: PreparedPath, i: number, x: number, z: number, out: { d: number; t: number }): { d: number; t: number } {
  const s = p.segments[i];
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-6), 0, 1);
  out.t = t;
  out.d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
  if (p.square) {
    const n = p.segments.length;
    const first = p.segments[0], last = p.segments[n - 1];
    for (const [ex, ez, ux, uz] of [
      [first.ax, first.az, first.ax - first.bx, first.az - first.bz],
      [last.bx, last.bz, last.bx - last.ax, last.bz - last.az],
    ]) {
      const len = Math.hypot(ux, uz) || 1e-6;
      const over = ((x - ex) * ux + (z - ez) * uz) / len;
      if (over <= 0) continue;
      const lat = Math.abs((x - ex) * uz - (z - ez) * ux) / len;
      out.d = p.halfWidth + (lat <= p.halfWidth ? over : Math.hypot(lat - p.halfWidth, over));
      break;
    }
  }
  return out;
}
const _seg = { d: 0, t: 0 };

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
  /** Where the water used to stand (the old shore, at the authored outline): `lakeDrawdown` m over the water. */
  readonly highWater: number | null;
  readonly lake: LakeShape | null;
  /** How far in from the old shore the water starts now (m). */
  readonly exposed: number;
  private patches: Patch[];
  private paths: PreparedPath[];
  private patchCentreHeights: number[];
  /** Indices of the flatten patches applied after the paths. */
  private pads: number[];

  /** The valley floor: the walls start past its edge. */
  private basin: Rect;

  /** `basin`: the world's valley floor (WorldSite.basin); by default the level's square plus basinMargin. */
  constructor(
    level: Pick<Level, 'terrain' | 'paths'>,
    private cfg: HeightConfig,
    basin?: Rect,
  ) {
    const r = playableRect(level);
    const m = cfg.basinMargin;
    this.basin = basin ?? { minX: r.minX - m, minZ: r.minZ - m, maxX: r.maxX + m, maxZ: r.maxZ + m };
    this.noise = new Noise2D(level.terrain.seed);
    this.detail = new Noise2D(level.terrain.seed + 101);
    this.patches = level.terrain.patches;
    const lk = level.terrain.lake;
    this.lake = lk ? new LakeShape(lk.outline, cfg.lakeOutlineStep, cfg.lakeShoreReach, cfg.lakeGridCell) : null;
    // A flatten levels to the ground as shaped by the patches before it.
    this.patchCentreHeights = [];
    this.patches.forEach((p, i) => this.patchCentreHeights.push(this.patchedHeight(p.center[0], p.center[1], i)));
    this.pads = this.patches.flatMap((p, i) => (p.kind === 'flatten' && p.overPaths ? [i] : []));
    this.paths = level.paths.map((p) => this.preparePath(p));
    this.highWater = this.lake ? this.computeHighWater() : null;
    this.waterLevel = this.highWater === null ? null : this.highWater - cfg.lakeDrawdown;
    this.exposed = this.lake ? Math.min(cfg.lakeExposed, this.lake.innerReach * 0.5) : 0;
  }

  /** Signed distance to the water's edge now (m, negative in the water); about the old shore's, moved in by the dried bed. */
  shoreDistance(x: number, z: number): number {
    return this.lake ? this.lake.distance(x, z) + this.exposed : Infinity;
  }

  /** How far (0..1) a point is out on the dried lakebed: 0 off it, 1 past the old shore's cut bank and above the water. */
  lakebed(x: number, z: number): number {
    if (!this.lake) return 0;
    const d = -this.lake.distance(x, z);
    return d <= 0 ? 0 : smoothstep(0, this.cfg.lakeScarpWidth, d) * (1 - smoothstep(this.exposed - 1, this.exposed + 1, d));
  }

  private preparePath(path: LevelPath): PreparedPath {
    const pts = resampleSpline(path.points, this.cfg.pathSampleStep);
    const curbed = path.surface === 'paved' && (path.sidewalk ?? 0) > 0;
    const halfWidth = path.width / 2 + (curbed ? path.sidewalk! : 0);
    const profiled = (path.smooth ?? 0) > 0;
    const c = this.cfg;
    const ys = profiled ? this.smoothedProfile(pts, path.smooth!) : null;
    // A road's deep cut or fill gets long, gentle banks (roadBankRun metres out per metre of height), not a wall.
    const wide = profiled && path.surface === 'paved';
    const banks = pts.map(([x, z], i) =>
      !ys ? c.pathBlend : wide ? Math.min(c.roadBankMax, Math.max(c.roadBankBlend, Math.abs(this.patchedHeight(x, z) - ys[i]) * c.roadBankRun)) : c.roadBankBlend,
    );
    let reach = 0;
    const segments: Segment[] = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const r = halfWidth + Math.max(banks[i], banks[i + 1]);
      reach = Math.max(reach, r);
      const s: Segment = {
        ax, az, bx, bz,
        ya: ys ? ys[i] : 0, yb: ys ? ys[i + 1] : 0,
        ba: banks[i], bb: banks[i + 1],
        minX: Math.min(ax, bx) - r, maxX: Math.max(ax, bx) + r,
        minZ: Math.min(az, bz) - r, maxZ: Math.max(az, bz) + r,
      };
      segments.push(s);
      minX = Math.min(minX, s.minX); maxX = Math.max(maxX, s.maxX);
      minZ = Math.min(minZ, s.minZ); maxZ = Math.max(maxZ, s.maxZ);
    }
    return { surface: path.surface ?? 'dirt', halfWidth, curbed, reach, profiled, drawn: !!path.look && path.surface !== 'paved', square: !!path.parking || path.markings === false, segments, minX, maxX, minZ, maxZ };
  }

  /**
   * The ground along `pts` with bumps shorter than about `window` metres
   * evened out (a moving average over arc length, run twice), so a road or
   * trail cuts through rises and fills dips instead of following every one.
   * Past the ends the line is taken to carry on level at its end heights,
   * and a gentle linear correction puts both ends back on the ground. The
   * result stays within `roadMaxCut` of the land (eased over
   * `roadMaxCutEase` metres), so a road climbs over a hill's shoulder
   * rather than running through it in a trench.
   */
  private smoothedProfile(pts: Vec2[], window: number): number[] {
    const ground = pts.map(([x, z]) => this.patchedHeight(x, z));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = cum[cum.length - 1];
    /** Moving average of the piecewise-linear profile over `w` metres, level beyond the ends. */
    const average = (src: number[], w: number) =>
      src.map((_, i) => {
        const a = cum[i] - w / 2;
        const b = cum[i] + w / 2;
        let sum = Math.max(0, -a) * src[0] + Math.max(0, b - total) * src[src.length - 1];
        for (let j = 0; j < src.length - 1; j++) {
          const lo = Math.max(a, cum[j]);
          const hi = Math.min(b, cum[j + 1]);
          if (hi <= lo) continue;
          const len = cum[j + 1] - cum[j] || 1;
          const y0 = lerp(src[j], src[j + 1], (lo - cum[j]) / len);
          const y1 = lerp(src[j], src[j + 1], (hi - cum[j]) / len);
          sum += ((y0 + y1) / 2) * (hi - lo);
        }
        return sum / w;
      });
    let ys = average(average(ground, window), window);
    const y0 = ground[0] - ys[0];
    const y1 = ground[ground.length - 1] - ys[ys.length - 1];
    ys = ys.map((y, i) => y + lerp(y0, y1, total > 0 ? cum[i] / total : 0));
    // Follow the big landforms: cut or fill at most roadMaxCut, then ease the kinks that leaves.
    const m = this.cfg.roadMaxCut;
    const k = this.cfg.roadMaxCutEase;
    ys = average(ys.map((y, i) => ground[i] + clamp(y - ground[i], -m, m)), k);
    const e0 = ground[0] - ys[0];
    const e1 = ground[ground.length - 1] - ys[ys.length - 1];
    return ys.map((y, i) => y + lerp(e0, e1, total > 0 ? cum[i] / total : 0));
  }

  /** Rolling hills plus the valley walls. */
  noiseHeight(x: number, z: number): number {
    const c = this.cfg;
    const n = this.noise;
    let h = n.fbm(x / c.hillScale, z / c.hillScale, 4) * c.hillAmp;
    h += this.detail.fbm(x / c.detailScale, z / c.detailScale, 3) * c.detailAmp;
    const r = c.bowlStart + rectDistance(this.basin, x, z);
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
      if (p.kind === 'raise') {
        h += p.amount * (1 - smoothstep(0, 1, d / p.radius));
      } else if (!p.overPaths) {
        h = this.flattenTo(h, d, p, i);
      }
    }
    return h;
  }

  private flattenTo(h: number, d: number, p: Extract<Patch, { kind: 'flatten' }>, i: number): number {
    const target = p.height ?? this.patchCentreHeights[i];
    const inner = clamp(p.falloff ?? 0.5, 0.01, 0.99);
    return lerp(h, target, 1 - smoothstep(inner, 1, d / p.radius));
  }

  /** Building pads (flatten with overPaths), over the ground with its paths in. */
  private padded(x: number, z: number, h: number): number {
    for (const i of this.pads) {
      const p = this.patches[i] as Extract<Patch, { kind: 'flatten' }>;
      const d = Math.hypot(x - p.center[0], z - p.center[1]);
      if (d < p.radius) h = this.flattenTo(h, d, p, i);
    }
    return h;
  }

  /** Nearest path within reach, or null. */
  nearestPath(x: number, z: number): PathHit | null {
    let best: PathHit | null = null;
    for (const p of this.paths) {
      if (x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      for (let i = 0; i < p.segments.length; i++) {
        const s = p.segments[i];
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        const { d, t } = segmentDistance(p, i, x, z, _seg);
        const px = s.ax + (s.bx - s.ax) * t;
        const pz = s.az + (s.bz - s.az) * t;
        const blend = lerp(s.ba, s.bb, t);
        if (d < p.halfWidth + blend && (!best || d < best.distance)) {
          best = { distance: d, x: px, z: pz, halfWidth: p.halfWidth, surface: p.surface, blend, y: p.profiled ? lerp(s.ya, s.yb, t) : undefined, drawn: p.drawn };
        }
      }
    }
    return best;
  }

  /**
   * Distance (m) from the outer edge of the nearest paved road as drawn:
   * its sidewalks, or else `shoulder` metres past the asphalt. Negative on
   * the road; Infinity when no paved road is within reach.
   */
  pavedEdgeDistance(x: number, z: number, shoulder: number): number {
    let best = Infinity;
    for (const p of this.paths) {
      if (p.surface !== 'paved' || x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      const outer = p.halfWidth + (p.curbed ? 0 : shoulder);
      for (let i = 0; i < p.segments.length; i++) {
        const s = p.segments[i];
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        best = Math.min(best, segmentDistance(p, i, x, z, _seg).d - outer);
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

  /** Weighted sum of path heights over overlapping banks; the nearer path dominates. */
  private static blendAdd(acc: { wSum: number; ySum: number; wMax: number }, w: number, y: number): void {
    const k = w * w * w * w;
    acc.wSum += k;
    acc.ySum += k * y;
    acc.wMax = Math.max(acc.wMax, w);
  }

  /**
   * The land with the smoothed roads and trails (`smooth`) worked in. Where their banks overlap (two
   * turns of a winding trail, a junction) the heights are averaged, weighted toward the nearer, so the
   * ground between them is a smooth slope rather than a step where one takes over.
   */
  private profiledHeight(x: number, z: number, nearest?: NearestOut): number {
    const land = this.patchedHeight(x, z);
    const acc = { wSum: 0, ySum: 0, wMax: 0 };
    for (const p of this.paths) {
      if (!p.profiled || x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      for (const s of p.segments) {
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-6), 0, 1);
        const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
        const blend = lerp(s.ba, s.bb, t);
        if (d >= p.halfWidth + blend) continue;
        HeightSampler.blendAdd(acc, 1 - smoothstep(p.halfWidth, p.halfWidth + blend, d), lerp(s.ya, s.yb, t));
        if (nearest && d < nearest.d) [nearest.d, nearest.halfWidth, nearest.surface, nearest.drawn] = [d, p.halfWidth, p.surface, p.drawn];
      }
    }
    return acc.wSum > 0 ? lerp(land, acc.ySum / acc.wSum, acc.wMax) : land;
  }

  /**
   * Then the other paths: each levels its banks to the ground at its nearest centreline point
   * (that ground already has the smoothed roads in, so a lane meets the highway at its level).
   */
  private pathedHeight(x: number, z: number): number {
    const nearest = _nearest;
    nearest.d = Infinity;
    const base = this.profiledHeight(x, z, nearest);
    const acc = { wSum: 0, ySum: 0, wMax: 0 };
    for (const p of this.paths) {
      if (p.profiled || x < p.minX || x > p.maxX || z < p.minZ || z > p.maxZ) continue;
      let near: { d: number; px: number; pz: number; blend: number } | null = null;
      for (let i = 0; i < p.segments.length; i++) {
        const s = p.segments[i];
        if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
        const { d, t } = segmentDistance(p, i, x, z, _seg);
        const px = s.ax + (s.bx - s.ax) * t;
        const pz = s.az + (s.bz - s.az) * t;
        const blend = lerp(s.ba, s.bb, t);
        if (d < p.halfWidth + blend && (!near || d < near.d)) near = { d, px, pz, blend };
      }
      if (!near) continue;
      HeightSampler.blendAdd(acc, 1 - smoothstep(p.halfWidth, p.halfWidth + near.blend, near.d), this.profiledHeight(near.px, near.pz));
      if (near.d < nearest.d) [nearest.d, nearest.halfWidth, nearest.surface, nearest.drawn] = [near.d, p.halfWidth, p.surface, p.drawn];
    }
    let h = acc.wSum > 0 ? lerp(base, acc.ySum / acc.wSum, acc.wMax) : base;
    // A worn trail sits a little below its banks; roads (paved, or unpaved drawn as meshes) are level.
    if (nearest.d < Infinity && !nearest.drawn) h -= this.cfg.pathDip[nearest.surface] * (1 - smoothstep(0, nearest.halfWidth, nearest.d));
    return this.pads.length ? this.padded(x, z, h) : h;
  }

  private computeHighWater(): number {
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
        const c = this.cfg, wl = this.waterLevel, hw = this.highWater!, e = this.exposed;
        // Inside the old shore: a cut bank where the waves used to reach, the dried bed falling from it to the
        // water, then the basin deepening toward the middle (by distance from the shore, so coves and points
        // keep their shape). Outside: the old shore rising gently.
        let target: number;
        const d = -sd;
        if (d > e) {
          const t = clamp((d - e) / Math.max(1, this.lake.innerReach - e), 0, 1);
          const wobble = this.detail.noise(x / 18, z / 18) * 0.35;
          target = wl - c.lakeShelf * Math.min(1, (d - e) / 3) - c.lakeDepth * (1 - (1 - t) * (1 - t)) + wobble * t;
        } else if (d > 0) {
          const bank = c.lakeScarp * smoothstep(0, c.lakeScarpWidth, d);
          const u = clamp((d - c.lakeScarpWidth * 0.5) / (e - c.lakeScarpWidth * 0.5), 0, 1);
          // A little steeper near the water, where it drew down fastest.
          const fall = (c.lakeDrawdown - c.lakeScarp) * (0.85 * u + 0.15 * u * u);
          const rough = this.detail.noise(x / 7, z / 7) * c.lakeBedRipple * Math.sin(Math.PI * u);
          target = hw - bank - fall + rough;
        } else {
          target = hw + sd * c.shoreSlope;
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
