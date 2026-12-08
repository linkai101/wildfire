/**
 * Roads, built from the "Modular Roads" packs (see roadKit.ts and
 * RoadKitAssets.ts), draped a few centimetres over the terrain (the player
 * walks on the terrain underneath). Gravel and dirt paths without a `look`
 * (the trails) stay painted into the ground colour.
 *
 *  - Every road is the pack's straight tile bent along its spline: the tile's
 *    cross-section (asphalt, curb, sidewalk) swept along the road, each part
 *    stretched to the road's widths (`width`, `sidewalk`), with the texture
 *    laid tile by tile. Roads without sidewalks keep only the asphalt.
 *  - Where a road ends on another (a T), the pack's T piece sits on the parent,
 *    its arms stretched to both roads; the parent stops either side of it and
 *    the branch starts at its edge.
 *  - A curbed road that just stops gets the pack's dead end. Where a road runs
 *    on into another, its asphalt eases to the wider of the two and its curb
 *    and sidewalk grow out of the asphalt edge (`roads.taper`).
 *  - `culdesac: true` paths: a round turnaround at their first point (width =
 *    diameter): the tile's curb and sidewalk swept round it, open where a
 *    street enters, and an asphalt disc.
 *  - `markings: false` (pads) and `driveway: true`: flat strips in the
 *    pack's plain asphalt and its concrete.
 *  - `parking` paths: a lot from the Parking pack, an aisle down the path and
 *    a row of 90° stalls each side, one marked for accessible parking.
 *  - Dirt and gravel paths with a `look`: the Dirt roads pack's tile swept
 *    along them (a deck between ragged shoulders), in that look's texture.
 *    An end on another road starts just inside its edge (a paved road's, or
 *    an unpaved one's deck, there a little lower so that one draws over the
 *    strip they share), and the mouth flares. A free end rounds off. A path
 *    whose ends meet is a loop.
 *
 * The material pulls the depth toward the camera (`roads.depthPull`) so
 * coarse terrain never covers the ribbons.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material, type Texture } from 'three';
import { config } from '../config';
import { hexToLinear } from '../art/color';
import { resampleSpline, type HeightSampler } from './HeightSampler';
import type { LevelPath, Rect, Vec2 } from './levelTypes';
import { inRect } from './levelTypes';
import { continues, cornersOnLine, findJunctions, nearestOnLine, ringFillets, type Corner, type JunctionLine } from './junctions';
import { smoothstep } from './noise';
import { SurfaceGrid } from './surfaceGrid';
import { knotsFor, remap, ribbonFaces, stallRun, tagFaces, tileSegments, trimToEdge, type Knots, type KitMesh, type ProfileFace, type RoleFace } from './roadKit';
import type { RoadKit } from './RoadKitAssets';

type V3 = [number, number, number];
type UV = [number, number];

/** Triangles per texture. */
class Out {
  buckets = new Map<string, { pos: number[]; nrm: number[]; uv: number[]; col: number[] }>();
  constructor(
    private tint: V3,
    private surface: SurfaceGrid,
  ) {}

  /** A triangle facing `n` (wound to match), in `col` (else the roads' tint). */
  tri(tex: string, a: V3, b: V3, c: V3, ua: UV, ub: UV, uc: UV, n: V3, col: V3 = this.tint): void {
    let bk = this.buckets.get(tex);
    if (!bk) this.buckets.set(tex, (bk = { pos: [], nrm: [], uv: [], col: [] }));
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
    const fx = c[0] - a[0], fy = c[1] - a[1], fz = c[2] - a[2];
    const gx = ey * fz - ez * fy, gy = ez * fx - ex * fz, gz = ex * fy - ey * fx;
    const flip = gx * n[0] + gy * n[1] + gz * n[2] < 0;
    const vs = flip ? [a, c, b] : [a, b, c];
    if (n[1] > 0.5) this.surface.add(a, b, c);
    const us = flip ? [ua, uc, ub] : [ua, ub, uc];
    for (let k = 0; k < 3; k++) {
      bk.pos.push(vs[k][0], vs[k][1], vs[k][2]);
      bk.nrm.push(n[0], n[1], n[2]);
      bk.uv.push(us[k][0], us[k][1]);
      bk.col.push(col[0], col[1], col[2]);
    }
  }
}

/** A road's centreline by distance: position and the unit "across" direction (the tile's local +x). */
interface Track {
  length: number;
  /** Distances of the resampled points (segments are cut there). */
  samples: number[];
  at(s: number): { x: number; z: number; ax: number; az: number };
}

/** `closed`: the points are a loop (the last repeats the first), so the ends take their direction from each other. */
function trackOf(pts: Vec2[], closed = false): Track {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const n = pts.length;
  const across = pts.map((_, i) => {
    const [ax, az] = pts[closed && i === 0 ? n - 2 : Math.max(0, i - 1)];
    const [bx, bz] = pts[closed && i === n - 1 ? 1 : Math.min(n - 1, i + 1)];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // The tile's local +x when it runs along +z: (tz, -tx).
    return [(bz - az) / len, -(bx - ax) / len] as Vec2;
  });
  return {
    length: cum[cum.length - 1],
    samples: cum,
    at(s) {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const t = Math.max(0, Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
      const ax = across[i - 1][0] + (across[i][0] - across[i - 1][0]) * t;
      const az = across[i - 1][1] + (across[i][1] - across[i - 1][1]) * t;
      const l = Math.hypot(ax, az) || 1;
      return { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, z: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, ax: ax / l, az: az / l };
    },
  };
}

/** A closed Catmull-Rom loop through `points` (the last may repeat the first), resampled about every `step` m; the result repeats its first point at the end. */
function resampleLoop(points: Vec2[], step: number): Vec2[] {
  const p = Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) < 1e-6 ? points.slice(0, -1) : points;
  const n = p.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [p[(i - 1 + n) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
    const k = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(out[0]);
  return out;
}

/** Whether a path is a loop: more than two points, the last back on the first. */
const isLoop = (p: LevelPath) => p.points.length > 2 && Math.hypot(p.points[0][0] - p.points[p.points.length - 1][0], p.points[0][1] - p.points[p.points.length - 1][1]) < 0.5;

interface KitRoad {
  path: LevelPath;
  line: JunctionLine;
  track: Track;
  knots: Knots;
  lift: number;
  tex: string;
  tile: number;
  curbed: boolean;
}

export class Roads {
  readonly group = new Group();
  /** The tops of the asphalt, curbs and sidewalks, for standing props on them (heightAt). */
  private readonly surface = new SurfaceGrid(config.roads.surfaceCell);

  /** `paths`: the paved roads among these are built, clipped to `bounds`; `materialFor` makes the material for one of the kit's textures. */
  constructor(sampler: HeightSampler, paths: LevelPath[], kit: RoadKit | null, materialFor: (map: Texture) => Material, bounds: Rect) {
    this.group.name = 'roads';
    if (!kit) return;
    const c = config.roads;
    const P = kit.profile;
    const tileKnots = P.knots;
    const out = new Out(hexToLinear(c.tint), this.surface);
    const ground = (x: number, z: number) => sampler.height(x, z);
    const liftFor = (outer: number) => c.lift + outer * c.liftPerMetre;
    const lift3 = (y: number, lift: number) => (y - P.deck) * c.heightScale + lift;

    // ------------------------------------------------------------ sweeping the tile's cross-section
    type Act = 'draw' | 'plain' | 'skip';
    /**
     * Sweep `faces` along `track` over [from, to], their lateral offsets moved into `knots` (or the
     * knots at each distance, with how far the curb and walk rise there, 0..1, for tapers). `decide`
     * may leave a face out at a distance, or draw it without its paint; `cuts` are distances where
     * its answer changes.
     */
    const sweep = <F extends ProfileFace>(
      tex: string,
      track: Track,
      from: number,
      to: number,
      faces: F[],
      knots: Knots | ((s: number) => { knots: Knots; rise: number }),
      tile: number,
      lift: number,
      margin: number,
      decide?: (s: number, f: F) => Act,
      cuts: number[] = [],
    ) => {
      const shape = typeof knots === 'function' ? knots : () => ({ knots, rise: 1 });
      const rings = new Map<number, { x: number; z: number; ax: number; az: number; knots: Knots; rise: number; g: Map<number, number> }>();
      const ring = (s: number) => {
        let r = rings.get(s);
        if (!r) rings.set(s, (r = { ...track.at(s), ...shape(s), g: new Map() }));
        return r;
      };
      const vert = (r: ReturnType<typeof ring>, x: number, y: number): V3 => {
        const o = remap(x, tileKnots, r.knots);
        const px = r.x + r.ax * o, pz = r.z + r.az * o;
        let g = r.g.get(o);
        if (g === undefined) r.g.set(o, (g = ground(px, pz)));
        const up = lift3(y, lift) - lift;
        return [px, g + lift + (y > P.deck ? up * r.rise : up), pz];
      };
      const samples = cuts.length ? [...track.samples, ...cuts].sort((a, b) => a - b) : track.samples;
      for (const seg of tileSegments(samples, from, to, tile)) {
        const A = ring(seg.a), B = ring(seg.b);
        if (!inRect(bounds, A.x, A.z, -margin) && !inRect(bounds, B.x, B.z, -margin)) continue;
        // The walk may lie inside the asphalt edge (a curb corner): its faces then face the other way.
        const flip = A.knots.outer < A.knots.asphalt ? -1 : 1;
        const mid = (seg.a + seg.b) / 2;
        for (const f of faces) {
          const act = decide ? decide(mid, f) : 'draw';
          if (act === 'skip') continue;
          const [ua, ub] = act === 'plain' && 'plainU' in f ? [f.plainU as number, f.plainU as number] : [f.ua, f.ub];
          const va = f.v0 + (f.v1 - f.v0) * seg.fa, vb = f.v0 + (f.v1 - f.v0) * seg.fb;
          const aa = vert(A, f.a[0], f.a[1]), ab = vert(A, f.b[0], f.b[1]);
          const ba = vert(B, f.a[0], f.a[1]), bb = vert(B, f.b[0], f.b[1]);
          const n: V3 = [A.ax * f.n[0] * flip, f.n[1], A.az * f.n[0] * flip];
          out.tri(tex, aa, ab, ba, [ua, va], [ub, va], [ua, vb], n);
          out.tri(tex, ab, bb, ba, [ub, va], [ub, vb], [ua, vb], n);
        }
      }
    };
    /** A whole piece at `origin`, its local x along `X` and z along `Z` (unit, a quarter turn apart), each remapped. */
    const place = (tex: string, m: KitMesh, origin: Vec2, X: Vec2, Z: Vec2, mapX: (x: number) => number, mapZ: (z: number) => number, lift: number) => {
      const n = m.pos.length / 9;
      for (let t = 0; t < n; t++) {
        const ny = m.nrm[t * 9 + 1];
        if (ny < -0.5) continue;
        const vs: V3[] = [];
        const us: UV[] = [];
        for (let k = 0; k < 3; k++) {
          const i = t * 3 + k;
          const lx = mapX(m.pos[i * 3]), lz = mapZ(m.pos[i * 3 + 2]);
          const px = origin[0] + X[0] * lx + Z[0] * lz, pz = origin[1] + X[1] * lx + Z[1] * lz;
          vs.push([px, ground(px, pz) + lift3(m.pos[i * 3 + 1], lift), pz]);
          us.push([m.uv[i * 2], m.uv[i * 2 + 1]]);
        }
        const nx = m.nrm[t * 9], nz = m.nrm[t * 9 + 2];
        out.tri(tex, vs[0], vs[1], vs[2], us[0], us[1], us[2], [X[0] * nx + Z[0] * nz, ny, X[1] * nx + Z[1] * nz]);
      }
    };
    /** White bars painted across `track` between s0 and s1, over lateral offsets [l0, l1] (zebra stripes, or one bar). */
    const paint = (track: Track, s0: number, s1: number, l0: number, l1: number, lift: number, bar = Infinity, gap = 0) => {
      const uv: UV = [c.paintU, P.vMid];
      const A = track.at(s0), B = track.at(s1);
      const pt = (r: typeof A, o: number): V3 => {
        const x = r.x + r.ax * o, z = r.z + r.az * o;
        return [x, ground(x, z) + lift, z];
      };
      for (let o = l0; o < l1 - 0.05; o += bar + gap) {
        const o1 = Math.min(l1, o + bar);
        out.tri(c.textures.street, pt(A, o), pt(A, o1), pt(B, o), uv, uv, uv, [0, 1, 0]);
        out.tri(c.textures.street, pt(A, o1), pt(B, o1), pt(B, o), uv, uv, uv, [0, 1, 0]);
      }
    };

    // ------------------------------------------------------------ the roads
    const paved = paths.filter((p) => p.surface === 'paved');
    const isKit = (p: LevelPath) => !p.driveway && !p.culdesac && !p.parking && p.markings !== false;
    const roads: KitRoad[] = paved.filter(isKit).map((p) => {
      const pts = resampleSpline(p.points, c.step);
      const sw = p.sidewalk ?? 0;
      const half = p.width / 2;
      return {
        path: p,
        line: { id: p.id, pts, half, sidewalk: sw },
        track: trackOf(pts),
        knots: knotsFor(half, sw, tileKnots),
        lift: liftFor(half + sw),
        tex: sw >= c.mainSidewalk ? c.textures.main : sw > 0 ? c.textures.street : c.textures.open,
        tile: P.length * (half / tileKnots.asphalt) * c.tileStretch,
        curbed: sw > 0,
      };
    });
    const lines = roads.map((r) => r.line);
    const byId = new Map(roads.map((r) => [r.path.id, r]));
    const rings = paved.filter((p) => p.culdesac);
    const faces = tagFaces(P, c.edgeStrip, c.centreStrip);
    const deckFaces = faces.filter((f) => f.role !== 'walk');
    const walkOut = faces.filter((f) => f.role === 'walk' && f.side > 0);
    const lanePlain = faces.find((f) => f.role === 'lane')!.plainU;
    const cw = c.crosswalk;

    // Junctions (Ts): the parent runs on through; across the branch's mouth its curb and walk open and
    // its edge line breaks, rounded curb corners join the two walks, and the branch starts at the
    // parent's asphalt edge with a crosswalk in line with the parent's walk and a stop bar behind it.
    interface Tee {
      parent: KitRoad;
      branch: KitRoad;
      atEnd: boolean;
      /** Parent: the mouth (distances along it), the side it opens on, and a crosswalk band across it (or null). */
      mouth: [number, number];
      side: number;
      across: [number, number] | null;
      /** Branch, measured from the junction: where it starts (its asphalt and walk, at the corners' ends), its crosswalk, its stop bar, where its paint resumes. */
      walkFrom: number;
      walk: [number, number];
      stop: [number, number];
      paintFrom: number;
      corners: Corner[];
    }
    const tees: Tee[] = [];
    for (const j of findJunctions(lines)) {
      const parent = byId.get(j.parent)!, branch = byId.get(j.branch)!;
      const pH = parent.line.half, bH = branch.line.half;
      const corners = cornersOnLine(j, parent.line, bH, c.cornerRadius);
      const alongOf = (p: Vec2) => nearestOnLine(p, parent.line.pts).along;
      const outOf = (p: Vec2) => (p[0] - j.at[0]) * j.out[0] + (p[1] - j.at[1]) * j.out[1];
      const m = corners.map((k) => alongOf(k.tp));
      const mouth: [number, number] = [Math.min(...m), Math.max(...m)];
      const at = parent.track.at(j.along);
      const side = Math.sign(at.ax * j.out[0] + at.az * j.out[1]) || 1;
      const mid = pH + parent.line.sidewalk / 2;
      const w0 = Math.max(pH + cw.clear, mid - cw.width / 2);
      const walk: [number, number] = [w0, w0 + cw.width];
      const stop: [number, number] = [walk[1] + cw.stopGap, walk[1] + cw.stopGap + cw.stopWidth];
      const across: [number, number] | null = parent.line.sidewalk >= c.mainSidewalk ? [mouth[1] + cw.clear, mouth[1] + cw.clear + cw.width] : null;
      tees.push({ parent, branch, atEnd: j.atEnd, mouth, side, across, walkFrom: Math.max(...corners.map((k) => outOf(k.tb))), walk, stop, paintFrom: stop[1] + cw.clear, corners });
    }

    // Turnarounds: each street end in one, with its rounded curb corners and where the street starts.
    const ringJoins = rings.flatMap((ring) => {
      const centre = ring.points[0];
      const R = ring.width / 2;
      return roads.flatMap((road) =>
        [false, true].flatMap((atEnd) => {
          const e = atEnd ? road.line.pts[road.line.pts.length - 1] : road.line.pts[0];
          if (Math.hypot(e[0] - centre[0], e[1] - centre[1]) > 1) return [];
          const len = road.track.length;
          const q = road.track.at(atEnd ? Math.max(0, len - R - 4) : Math.min(len, R + 4));
          const dx = q.x - centre[0], dz = q.z - centre[1];
          const l = Math.hypot(dx, dz) || 1;
          const dir: Vec2 = [dx / l, dz / l];
          return [{ ring, road, atEnd, dir, ...ringFillets(centre, R, dir, road.line.half, c.cornerRadius) }];
        }),
      );
    });

    for (const r of roads) {
      const { track, knots } = r;
      const len = track.length;
      const roadFaces = r.curbed ? faces : deckFaces;
      let from = 0, to = len;
      const ends = { start: 'free', end: 'free' } as Record<'start' | 'end', 'tee' | 'ring' | 'free'>;
      const asParent = tees.filter((t) => t.parent === r);
      const asBranch = tees.filter((t) => t.branch === r);
      for (const t of asBranch) {
        if (t.atEnd) [to, ends.end] = [len - t.walkFrom, 'tee'];
        else [from, ends.start] = [t.walkFrom, 'tee'];
      }
      // A street ending in a turnaround stops where its rounded curb corners end.
      for (const rj of ringJoins) {
        if (rj.road !== r) continue;
        if (rj.atEnd) [to, ends.end] = [len - rj.start, 'ring'];
        else [from, ends.start] = [rj.start, 'ring'];
      }
      // Where it runs on into another road: ease the asphalt to that road's width, and grow the curb and walk out of the asphalt edge.
      const tapers: { s: number; dir: number; half: number }[] = [];
      for (const atEnd of [false, true]) {
        if (ends[atEnd ? 'end' : 'start'] !== 'free' || !continues(lines, r.line, atEnd)) continue;
        const e = atEnd ? r.line.pts[r.line.pts.length - 1] : r.line.pts[0];
        const other = roads.find((o) => o !== r && [o.line.pts[0], o.line.pts[o.line.pts.length - 1]].some((q) => Math.hypot(q[0] - e[0], q[1] - e[1]) < 1));
        const half = Math.max(r.line.half, other?.line.half ?? r.line.half);
        tapers.push({ s: atEnd ? to : from, dir: atEnd ? -1 : 1, half });
      }
      const shape = (s: number) => {
        let k = knots;
        let rise = 1;
        for (const t of tapers) {
          const u = Math.min(1, ((s - t.s) * t.dir) / c.taper);
          if (u >= 1) continue;
          const e = u * u * (3 - 2 * u);
          const half = t.half + (r.line.half - t.half) * e;
          k = knotsFor(half, r.line.sidewalk * e, tileKnots);
          rise = Math.min(rise, e);
        }
        return { knots: k, rise };
      };
      // Junction openings and paint breaks along this road.
      const cuts: number[] = [];
      for (const t of asParent) cuts.push(...t.mouth, ...(t.across ?? []));
      const fromJ = (t: Tee, d: number) => (t.atEnd ? len - d : d);
      for (const t of asBranch) cuts.push(fromJ(t, t.paintFrom));
      const noLines = r.path.lines === false;
      const decide = (s: number, f: RoleFace): Act => {
        if (noLines && (f.role === 'edge' || f.role === 'centre')) return 'plain';
        for (const t of asParent) {
          if (s > t.mouth[0] && s < t.mouth[1] && f.side === t.side) {
            if (f.role === 'walk') return 'skip';
            if (f.role === 'edge') return 'plain';
          }
          if (t.across && s > t.across[0] && s < t.across[1] && (f.role === 'edge' || f.role === 'centre')) return 'plain';
        }
        for (const t of asBranch) {
          const d = t.atEnd ? len - s : s;
          if ((f.role === 'edge' || f.role === 'centre') && d < t.paintFrom) return 'plain';
        }
        return 'draw';
      };
      sweep(r.tex, track, from, to, roadFaces, tapers.length ? shape : knots, r.tile, r.lift, knots.outer, asParent.length || asBranch.length || noLines ? decide : undefined, cuts);
      // Free ends: a curbed road that just stops gets the dead end (one that runs on tapers into the next, above).
      if (!r.curbed) continue;
      for (const atEnd of [false, true]) {
        if (ends[atEnd ? 'end' : 'start'] !== 'free') continue;
        const sEnd = atEnd ? to : from;
        const at = track.at(sEnd);
        if (!inRect(bounds, at.x, at.z, -knots.outer)) continue;
        if (continues(lines, r.line, atEnd)) continue;
        // The piece points on past the end, its open side (-z) on the road's end.
        const Z: Vec2 = atEnd ? [-at.az, at.ax] : [at.az, -at.ax];
        const X: Vec2 = [Z[1], -Z[0]];
        const k = r.line.half / tileKnots.asphalt;
        const back = (P.length / 2) * k;
        const origin: Vec2 = [at.x + Z[0] * back, at.z + Z[1] * back];
        place(c.textures.end, kit.end, origin, X, Z, (x) => remap(x, tileKnots, knots), (z) => (z < 0 ? z * k : remap(z, tileKnots, knots)), r.lift);
      }
    }

    // ------------------------------------------------------------ junction corners and paint
    const curbOf = (k: Knots) => k.curb - k.asphalt;
    /** A rounded curb corner: the tile's walk swept round the arc, inside it (the asphalt is outside), its widths easing from `a` to `b`. */
    const cornerArc = (tex: string, k: Corner, a: KitRoad | { knots: Knots; line: { sidewalk: number } }, b: KitRoad, lift: number) => {
      const R = c.cornerRadius;
      const sweepAngle = k.a1 - k.a0;
      const length = Math.abs(sweepAngle) * R;
      const track: Track = {
        length,
        samples: Array.from({ length: c.cornerSegments + 1 }, (_, i) => (i * length) / c.cornerSegments),
        at: (s) => {
          const ang = k.a0 + (sweepAngle * s) / length;
          return { x: k.centre[0], z: k.centre[1], ax: Math.cos(ang), az: Math.sin(ang) };
        },
      };
      const shape = (s: number) => {
        const u = s / length;
        const e = u * u * (3 - 2 * u);
        const walk = a.line.sidewalk + (b.line.sidewalk - a.line.sidewalk) * e;
        const curb = curbOf(a.knots) + (curbOf(b.knots) - curbOf(a.knots)) * e;
        return { knots: { asphalt: R, curb: R - curb, outer: R - walk }, rise: 1 };
      };
      sweep(tex, track, 0, length, walkOut, shape, P.length, lift, R);
    };
    /** Points along a corner's arc from tp to tb (or back), each with its lift eased from `liftP` to `liftB`. */
    const arcPts = (k: Corner, back: boolean, liftP: number, liftB: number): V3[] => {
      const n = c.cornerSegments;
      const pts: V3[] = [];
      for (let i = 0; i <= n; i++) {
        const u = back ? 1 - i / n : i / n;
        const ang = k.a0 + (k.a1 - k.a0) * u;
        const x = k.centre[0] + Math.cos(ang) * c.cornerRadius, z = k.centre[1] + Math.sin(ang) * c.cornerRadius;
        pts.push([x, ground(x, z) + liftP + (liftB - liftP) * u, z]);
      }
      return pts;
    };
    /** Plain asphalt filling a closed outline (the mouth of a junction), fanned from its centroid; its points carry their own heights. */
    const fill = (tex: string, poly: V3[]) => {
      let cx = 0, cz = 0, cy = 0;
      for (const p of poly) [cx, cy, cz] = [cx + p[0], cy + p[1], cz + p[2]];
      const hub: V3 = [cx / poly.length, cy / poly.length, cz / poly.length];
      hub[1] = Math.max(hub[1], ground(hub[0], hub[2]) + Math.min(...poly.map((p) => p[1] - ground(p[0], p[2]))));
      const uv: UV = [lanePlain, P.vMid];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 1e-4) continue;
        out.tri(tex, hub, a, b, uv, uv, uv, [0, 1, 0]);
      }
    };
    for (const t of tees) {
      const { parent, branch } = t;
      if (!t.corners.some((k) => inRect(bounds, k.centre[0], k.centre[1], -c.cornerRadius))) continue;
      for (const k of t.corners) cornerArc(parent.tex, k, parent, branch, parent.lift);
      // The mouth: from the parent's asphalt edge, round both corners, to where the branch starts.
      const pH = parent.line.half, bH = branch.line.half;
      const along = t.corners.map((k) => nearestOnLine(k.tp, parent.line.pts).along);
      const [lo, hi] = along[0] <= along[1] ? [t.corners[0], t.corners[1]] : [t.corners[1], t.corners[0]];
      const edge: V3[] = [];
      for (let n = Math.max(1, Math.ceil((t.mouth[1] - t.mouth[0]) / c.step)), i = 0; i <= n; i++) {
        const a = parent.track.at(t.mouth[0] + ((t.mouth[1] - t.mouth[0]) * i) / n);
        const x = a.x + a.ax * t.side * pH, z = a.z + a.az * t.side * pH;
        edge.push([x, ground(x, z) + parent.lift, z]);
      }
      const b0 = branch.track.at(t.atEnd ? branch.track.length - t.walkFrom : t.walkFrom);
      const startEdge = (k: Corner): V3 => {
        const sgn = Math.sign((k.tb[0] - b0.x) * b0.ax + (k.tb[1] - b0.z) * b0.az) || 1;
        const x = b0.x + b0.ax * sgn * bH, z = b0.z + b0.az * sgn * bH;
        return [x, ground(x, z) + branch.lift, z];
      };
      fill(parent.tex, [...edge, ...arcPts(hi, false, parent.lift, branch.lift), startEdge(hi), startEdge(lo), ...arcPts(lo, true, parent.lift, branch.lift)]);
      // Zebra crosswalk across the branch, in line with the parent's walk, and the stop bar on the lane coming in.
      const bt = branch.track, bl = branch.track.length;
      const s = (d: number) => (t.atEnd ? bl - d : d);
      const paintLift = Math.max(branch.lift, parent.lift) + c.paintLift;
      const [w0, w1] = t.atEnd ? [s(t.walk[1]), s(t.walk[0])] : [s(t.walk[0]), s(t.walk[1])];
      // A zebra where the parent has sidewalks to join (in town); on an open road only the stop bar.
      if (parent.line.sidewalk > 0) paint(bt, w0, w1, -bH + cw.edge, bH - cw.edge, paintLift, cw.bar, cw.gap);
      // Traffic coming in drives toward the parent on its right: +x when the branch starts at the parent.
      const inSide = t.atEnd ? -1 : 1;
      const [s0, s1] = t.atEnd ? [s(t.stop[1]), s(t.stop[0])] : [s(t.stop[0]), s(t.stop[1])];
      const [l0, l1] = inSide > 0 ? [cw.edge * 0.5, bH - cw.edge] : [-bH + cw.edge, -cw.edge * 0.5];
      paint(bt, s0, s1, l0, l1, paintLift);
      // On a main street, a crosswalk across it beside the junction.
      if (t.across) paint(parent.track, t.across[0], t.across[1], -parent.line.half + cw.edge, parent.line.half - cw.edge, parent.lift + c.paintLift, cw.bar, cw.gap);
    }

    // ------------------------------------------------------------ turnarounds
    // The walk runs round the rim, open where a street joins; rounded curb corners carry it into the
    // street's walk, and the mouth between is filled to the rim, so nothing overlaps.
    const walkFaces = P.faces.filter((f) => Math.min(f.a[0], f.b[0]) >= tileKnots.asphalt - 1e-3);
    for (const ring of rings) {
      const [cx, cz] = ring.points[0];
      const R = ring.width / 2, sw = ring.sidewalk ?? 0;
      if (!inRect(bounds, cx, cz, -R - sw - c.cornerRadius)) continue;
      const lift = liftFor(R + sw);
      const knots = knotsFor(R, sw, tileKnots);
      const mid = R + sw / 2;
      const circ = 2 * Math.PI * mid;
      const seg = c.culdesacSegments;
      // Two turns' worth, so a run of walk may cross the seam.
      const samples = Array.from({ length: 2 * seg + 1 }, (_, i) => (i * circ) / seg);
      // Angle a is at s = -a * mid on this track.
      const track: Track = {
        length: 2 * circ,
        samples,
        at: (s) => {
          const a = -s / mid;
          return { x: cx, z: cz, ax: Math.cos(a), az: Math.sin(a) };
        },
      };
      const tex = c.textures.street;
      const joins = ringJoins.filter((j) => j.ring === ring);
      const sOf = (a: number) => (((-a * mid) % circ) + circ) % circ;
      // Each opening: its middle (on the track) and half-width, from the corners' rim points.
      const openings = joins.map((j) => {
        const half = Math.max(...j.corners.map((k) => Math.acos(Math.max(-1, Math.min(1, ((k.tp[0] - cx) * j.dir[0] + (k.tp[1] - cz) * j.dir[1]) / R)))));
        return { s: sOf(Math.atan2(j.dir[1], j.dir[0])), h: half * mid };
      });
      const inOpening = (s: number) => openings.some((o) => Math.abs(((s - o.s + circ * 1.5) % circ) - circ / 2) < o.h);
      if (sw > 0) {
        if (!openings.length) sweep(tex, track, 0, circ, walkFaces, knots, P.length, lift, R + sw);
        else {
          const s0 = (openings[0].s + openings[0].h) % circ;
          const cuts = openings.flatMap((o) => [o.s - o.h, o.s + o.h, o.s - o.h + circ, o.s + o.h + circ].map((v) => ((v % (2 * circ)) + 2 * circ) % (2 * circ)));
          sweep(tex, track, s0, s0 + circ, walkFaces, knots, P.length, lift, R + sw, (s) => (inOpening(s % circ) ? 'skip' : 'draw'), cuts);
        }
      }
      // The asphalt: a disc in the plain swatch, its rim where the walk's curb meets it.
      const u: UV = [lanePlain, P.vMid];
      const rimAt = (a: number): V3 => {
        const x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
        return [x, ground(x, z) + lift, z];
      };
      const centre: V3 = [cx, ground(cx, cz) + lift, cz];
      for (let k = 0; k < seg; k++) out.tri(tex, centre, rimAt((k / seg) * 2 * Math.PI), rimAt(((k + 1) / seg) * 2 * Math.PI), u, u, u, [0, 1, 0]);
      // Each street's mouth: the corners' walks, and the asphalt from the disc's rim (along its chords) to the street.
      for (const j of joins) {
        for (const k of j.corners) cornerArc(tex, k, { knots, line: { sidewalk: sw } }, j.road, lift);
        const [ka, kb] = j.corners;
        const angA = Math.atan2(ka.tp[1] - cz, ka.tp[0] - cx);
        let angB = Math.atan2(kb.tp[1] - cz, kb.tp[0] - cx);
        while (angB - angA > Math.PI) angB -= 2 * Math.PI;
        while (angB - angA < -Math.PI) angB += 2 * Math.PI;
        // The rim from A to B along the disc's own edges (its vertices between, the ends on their chords).
        const step = (2 * Math.PI) / seg;
        const onChord = (a: number): V3 => {
          const k0 = Math.floor(a / step);
          const p0 = rimAt(k0 * step), p1 = rimAt((k0 + 1) * step);
          const f = a / step - k0;
          return [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f, p0[2] + (p1[2] - p0[2]) * f];
        };
        const rim: V3[] = [onChord(angA)];
        const dirSign = Math.sign(angB - angA);
        for (let k = dirSign > 0 ? Math.floor(angA / step) + 1 : Math.ceil(angA / step) - 1; dirSign > 0 ? k * step < angB : k * step > angB; k += dirSign) rim.push(rimAt(k * step));
        rim.push(onChord(angB));
        // The corners' tp lie on the true circle; start them on the chord so the fill meets the disc exactly.
        const arcB = arcPts(kb, false, lift, j.road.lift);
        const arcA = arcPts(ka, true, lift, j.road.lift);
        arcB[0] = rim[rim.length - 1];
        arcA[arcA.length - 1] = rim[0];
        fill(tex, [...rim, ...arcB, ...arcA]);
      }
    }

    // ------------------------------------------------------------ lots and driveways
    for (const p of paved) {
      if (isKit(p) || p.culdesac || p.parking) continue;
      const pts = resampleSpline(p.points, c.step);
      if (!pts.some(([x, z]) => inRect(bounds, x, z, -p.width))) continue;
      const half = p.width / 2;
      const u = p.driveway ? P.concreteU : P.plainU;
      const face: ProfileFace = { a: [-tileKnots.asphalt, P.deck], b: [tileKnots.asphalt, P.deck], ua: u[0], ub: u[1], v0: P.vMid, v1: P.vMid, n: [0, 1] };
      const track = trackOf(pts);
      sweep(c.textures.street, track, 0, track.length, [face], { asphalt: half, curb: half, outer: half }, P.length, p.driveway ? c.lift : liftFor(half), half);
    }

    // ------------------------------------------------------------ parking lots
    // The aisle and the aprons at its ends in the lot texture's plain asphalt; each stall one cell of
    // its stall grid (its lines shared with the next), stretched to the stall's size.
    const pk = c.parking;
    const plain: UV = pk.plain;
    /**
     * A strip across `track` from s0 to s1 and lateral o0 to o1, cut every `cb.step` along, each
     * corner's uv from `uv(s, o)`; `clip(s)`, if given, caps |o| there (a lot's rounded corners).
     */
    const strip = (tex: string, track: Track, s0: number, s1: number, o0: number, o1: number, lift: number, uv: (s: number, o: number) => UV, clip?: (s: number) => number) => {
      const n = Math.max(1, Math.ceil((s1 - s0) / pk.curb.step));
      const pt = (s: number, o: number): V3 => {
        if (clip) o = Math.sign(o) * Math.min(Math.abs(o), clip(s));
        const r = track.at(s);
        const x = r.x + r.ax * o, z = r.z + r.az * o;
        return [x, ground(x, z) + lift, z];
      };
      for (let i = 0; i < n; i++) {
        const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
        out.tri(tex, pt(a, o0), pt(a, o1), pt(b, o0), uv(a, o0), uv(a, o1), uv(b, o0), [0, 1, 0]);
        out.tri(tex, pt(a, o1), pt(b, o1), pt(b, o0), uv(a, o1), uv(b, o1), uv(b, o0), [0, 1, 0]);
      }
    };
    for (const p of paved) {
      if (!p.parking) continue;
      const pts = resampleSpline(p.points, c.step);
      if (!pts.some(([x, z]) => inRect(bounds, x, z, -p.width))) continue;
      const track = trackOf(pts);
      const L = track.length, half = p.width / 2;
      const [sw, sd] = p.parking.stall ?? pk.stall;
      const aisle = Math.max(0.5, (p.parking.aisle ?? p.width - 2 * sd) / 2);
      const run = stallRun(L, sw, pk.endApron);
      const flat = () => plain;
      // Rounded corners (as the curb's): how far out the asphalt reaches at s.
      const rc = Math.max(0.1, Math.min(pk.curb.corner, half - 0.5, L / 2 - 0.5));
      const clip = (s: number) => {
        const e = Math.min(s, L - s);
        return e >= rc ? half : half - rc + Math.sqrt(Math.max(0, rc * rc - (rc - Math.max(0, e)) ** 2));
      };
      strip(pk.texture, track, 0, L, -aisle, aisle, pk.lift, flat);
      for (const side of [-1, 1]) {
        const [o0, o1] = side > 0 ? [aisle, half] : [-half, -aisle];
        strip(pk.texture, track, 0, run.from, o0, o1, pk.lift, flat, clip);
        strip(pk.texture, track, run.from + run.count * sw, L, o0, o1, pk.lift, flat, clip);
        // Stalls: u from the open end (at the aisle) to the head line at the lot's edge, v across the stall.
        for (let i = 0; i < run.count; i++) {
          const s0 = run.from + i * sw;
          const uv = (s: number, o: number): UV => [pk.stallU[0] + ((Math.abs(o) - aisle) / (half - aisle)) * (pk.stallU[1] - pk.stallU[0]), pk.stallV[0] + ((s - s0) / sw) * (pk.stallV[1] - pk.stallV[0])];
          strip(pk.texture, track, s0, s0 + sw, o0, o1, pk.lift, uv);
        }
      }
      // The accessible stall: the last on the +x side (the far end, on the right driving in), its symbol painted in it.
      if (run.count > 0) {
        const a = pk.accessible;
        const sMid = run.from + (run.count - 0.5) * sw;
        const oMid = aisle + (half - aisle) * a.from + a.size[0] / 2;
        const uv = (s: number, o: number): UV => [a.u[0] + ((o - (oMid - a.size[0] / 2)) / a.size[0]) * (a.u[1] - a.u[0]), a.v[0] + ((s - (sMid - a.size[1] / 2)) / a.size[1]) * (a.v[1] - a.v[0])];
        strip(a.texture, track, sMid - a.size[1] / 2, sMid + a.size[1] / 2, oMid - a.size[0] / 2, oMid + a.size[0] / 2, pk.lift + c.paintLift, uv);
      }
      // The curb: the base tile's curb and a band of its walk round the lot, its corners rounded, open
      // where a road or path ends in the lot (a road's own width; a path's with `gapPad` either side).
      const cb = pk.curb;
      const local = (q: Vec2) => {
        const n = nearestOnLine(q, pts);
        const dx = q[0] - n.at[0], dz = q[1] - n.at[1];
        // Across: +o is the lot's +x side (as track.at's ax, az).
        const r = track.at(n.along);
        return { s: n.along + dx * n.t[0] + dz * n.t[1], o: dx * r.ax + dz * r.az };
      };
      const openings: { edge: 'near' | 'far' | 'pos' | 'neg'; at: number; half: number; ramp: boolean }[] = [];
      for (const q of paths) {
        if (q === p) continue;
        for (const e of [q.points[0], q.points[q.points.length - 1]]) {
          const l = local(e);
          if (l.s < -2 || l.s > L + 2 || Math.abs(l.o) > half + 2) continue;
          const kit = q.surface === 'paved' && isKit(q);
          const gap = q.width / 2 + (kit ? 0 : cb.gapPad);
          const d = { near: l.s, far: L - l.s, pos: half - l.o, neg: half + l.o };
          const edge = (Object.keys(d) as (keyof typeof d)[]).reduce((a, b) => (d[b] < d[a] ? b : a));
          // A path's opening (not a road's, whose own curb corners meet the lot's) gets a dropped curb.
          openings.push({ edge, at: edge === 'near' || edge === 'far' ? l.o : l.s, half: gap, ramp: !kit });
        }
      }
      // The rim in lot coordinates, from the middle of the near end, every `cb.step` m.
      const rim: { s: number; o: number; open: boolean; ramp?: boolean }[] = [];
      const openingAt = (edge: string, at: number) => openings.find((g) => g.edge === edge && Math.abs(at - g.at) < g.half);
      const line = (edge: 'near' | 'far' | 'pos' | 'neg', s0: number, o0: number, s1: number, o1: number) => {
        const n = Math.max(1, Math.ceil(Math.hypot(s1 - s0, o1 - o0) / cb.step));
        for (let i = 0; i < n; i++) {
          const t = i / n, ss = s0 + (s1 - s0) * t, oo = o0 + (o1 - o0) * t;
          const g = openingAt(edge, edge === 'near' || edge === 'far' ? oo : ss);
          rim.push({ s: ss, o: oo, open: !!g, ramp: g?.ramp });
        }
      };
      const arc = (cs: number, co: number, a0: number) => {
        const n = Math.max(2, Math.ceil((rc * Math.PI) / 2 / cb.step));
        for (let i = 0; i < n; i++) {
          // From a0 a quarter turn back (the rim runs that way round the lot in lot coordinates).
          const a = a0 - ((i / n) * Math.PI) / 2;
          rim.push({ s: cs + Math.cos(a) * rc, o: co + Math.sin(a) * rc, open: false });
        }
      };
      line('near', 0, 0, 0, half - rc);
      arc(rc, half - rc, Math.PI);
      line('pos', rc, half, L - rc, half);
      arc(L - rc, half - rc, Math.PI / 2);
      line('far', L, half - rc, L, -half + rc);
      arc(L - rc, -half + rc, 0);
      line('neg', L - rc, -half, rc, -half);
      arc(rc, -half + rc, -Math.PI / 2);
      line('near', 0, -half + rc, 0, 0);
      rim.push(rim[0]);
      const world = rim.map(({ s: ss, o }): Vec2 => {
        const r = track.at(Math.max(0, Math.min(L, ss)));
        const t: Vec2 = [-r.az, r.ax];
        const ext = ss - Math.max(0, Math.min(L, ss));
        return [r.x + r.ax * o + t[0] * ext, r.z + r.az * o + t[1] * ext];
      });
      // The walk faces lie on the track's +x side: make that outward.
      let rimTrack = trackOf(world, true);
      const r0 = rimTrack.at(rimTrack.length / 8), mid = track.at(L / 2);
      const flip = (r0.x - mid.x) * r0.ax + (r0.z - mid.z) * r0.az < 0;
      if (flip) {
        world.reverse();
        rim.reverse();
        rimTrack = trackOf(world, true);
      }
      const openAt = (ps: number) => {
        let lo = 0, hi = rimTrack.samples.length - 1;
        while (hi - lo > 1) {
          const m = (lo + hi) >> 1;
          if (rimTrack.samples[m] <= ps) lo = m;
          else hi = m;
        }
        // A segment is open when its start point is (the rim was walked the other way when flipped).
        return flip ? rim[hi].open : rim[lo].open;
      };
      const curbW = tileKnots.curb - tileKnots.asphalt;
      const rimKnots: Knots = { asphalt: 0, curb: curbW, outer: curbW + cb.walk };
      // Where the rim meets a path's opening: the curb drops to the lot over `cb.ramp` m, so it ends without a step.
      const rampEnds: number[] = [];
      const S = rimTrack.samples;
      for (let i = 0; i + 1 < rim.length && i + 1 < S.length; i++) {
        const a = rim[flip ? i + 1 : i], b = rim[flip ? Math.min(i + 2, rim.length - 1) : i + 1];
        if (a.open !== b.open && (a.ramp || b.ramp)) rampEnds.push(S[i + 1]);
      }
      const RL = rimTrack.length;
      const rimShape = (ps: number) => {
        let d = Infinity;
        for (const e of rampEnds) d = Math.min(d, Math.abs(ps - e), RL - Math.abs(ps - e));
        return { knots: rimKnots, rise: cb.ramp > 0 ? smoothstep(0, cb.ramp, d) : 1 };
      };
      const rampCuts = rampEnds.flatMap((e) => [e - cb.ramp, e - cb.ramp / 2, e + cb.ramp / 2, e + cb.ramp].filter((v) => v > 0 && v < RL));
      sweep(c.textures.street, rimTrack, 0, RL, walkFaces, rimShape, P.length, pk.lift, half + cb.walk + 2, (ps) => (openAt(ps) ? 'skip' : 'draw'), rampCuts);
    }

    // ------------------------------------------------------------ unpaved roads
    // The dirt tile's cross-section swept along each dirt or gravel path with a look, stretched to its
    // width. An end on another road starts just inside its edge (a paved road's drawn edge, an unpaved
    // one's deck), and the mouth flares, the tracks spreading out.
    const D = c.dirt;
    const tileR = kit.dirt;
    const unpaved = paths
      .filter((p) => p.surface !== 'paved' && p.look && D.looks[p.look])
      .map((p) => {
        const loop = isLoop(p);
        // A short one (a pad) is cut finer, so its rounded ends come out smooth.
        let run = 0;
        for (let i = 1; i < p.points.length; i++) run += Math.hypot(p.points[i][0] - p.points[i - 1][0], p.points[i][1] - p.points[i - 1][1]);
        const step = run < 4 * p.width ? Math.min(D.step, p.width / 12) : D.step;
        const pts = loop ? resampleLoop(p.points, step) : resampleSpline(p.points, step);
        return { p, loop, pts, half: p.width / 2, track: trackOf(pts, loop) };
      });
    const smooth = (u: number) => u * u * (3 - 2 * u);
    /** The share of an unpaved road's half-width that is its deck (the rest, its shoulders). */
    const deckShare = Math.max(...tileR.pts.filter((q) => q.y >= tileR.deck - 1e-4).map((q) => Math.abs(q.x))) / tileR.half;
    /**
     * What an unpaved road may end on: every paved road and every other unpaved road. `out(p)` is how
     * far p is outside its edge (negative inside): a paved road's drawn edge (a lot's is its rectangle,
     * square at the ends), an unpaved one's deck. `on` is how far outside that an end still lies on it.
     */
    interface Edge { paved: boolean; lot?: boolean; out: (p: Vec2) => number; on: number }
    const lineEdge = (pts: Vec2[], edge: number) => (p: Vec2) => nearestOnLine(p, pts).d - edge;
    const edges: Edge[] = paved
      .filter((p) => !p.culdesac && !p.driveway)
      .map((p) => {
        const pts = resampleSpline(p.points, c.step);
        if (!p.parking) return { paved: true, out: lineEdge(pts, p.width / 2 + (p.sidewalk ?? 0)), on: 0 };
        const half = p.width / 2;
        const L = nearestOnLine(pts[pts.length - 1], pts).length;
        return { paved: true, out: (q: Vec2) => {
          const n = nearestOnLine(q, pts);
          const dx = q[0] - n.at[0], dz = q[1] - n.at[1];
          const sx = n.along + dx * n.t[0] + dz * n.t[1];
          const o = Math.abs(dx * n.t[1] - dz * n.t[0]);
          const ds = Math.max(-sx, sx - L), dO = o - half;
          return ds > 0 && dO > 0 ? Math.hypot(ds, dO) : Math.max(ds, dO);
        }, on: 0, lot: true };
      });
    for (const d of unpaved) {
      const look = D.looks[d.p.look!];
      const faces = ribbonFaces(tileR, look.ruts, look.plainV ?? D.plainV);
      const tint = hexToLinear(look.tint);
      const len = d.track.length;
      // Its ends: what each lies on, how far in from it the surface starts, and that road's half-width.
      const ends = d.loop
        ? []
        : [false, true].map((atEnd) => {
            const e = atEnd ? d.pts[d.pts.length - 1] : d.pts[0];
            const pointAt = (s: number): Vec2 => {
              const r = d.track.at(atEnd ? len - s : s);
              return [r.x, r.z];
            };
            // Another unpaved road takes this end only if it is a loop or no narrower (a pad and the road into it each lie on the other).
            const others: Edge[] = unpaved
              .filter((o) => o !== d && (o.loop || o.half >= d.half))
              .map((o) => ({ paved: false, out: lineEdge(o.pts, o.half * deckShare), on: o.half * (1 - deckShare) }));
            const on = [...edges, ...others].find((o) => o.out(e) <= o.on);
            if (!on) return null;
            // It starts just inside that edge; the mouth flares from the edge out.
            const trim = trimToEdge((s) => on.out(pointAt(s)), -D.overlap, len);
            return { atEnd, paved: on.paved, lot: !!on.lot, trim, reach: trim + D.overlap };
          });
      const from = ends[0]?.trim ?? 0, to = len - (ends[1]?.trim ?? 0);
      if (to - from < 0.5) continue;
      // A free end rounds off (a pad's or a spur's), its edge drawn in to a point.
      const round = Math.min(d.half, (to - from) / 2) * D.endRound;
      /** Half-width and deck height at distance s: flared and (under another unpaved road) lowered near a mouth, rounded at a free end. */
      const shape = (s: number) => {
        let half = d.half, lift = D.lift;
        if (!d.loop && round > 0)
          for (const [e, fromEnd] of [[ends[0], s - from], [ends[1], to - s]] as const) {
            if (e || fromEnd >= round) continue;
            const k = 1 - Math.max(0, fromEnd) / round;
            half *= Math.max(0.05, Math.sqrt(1 - k * k));
          }
        for (const e of ends) {
          if (!e) continue;
          const fromEnd = e.atEnd ? len - s : s;
          // Into a lot it runs on at its own width, through the curb's opening (no flare over the curb).
          if (!e.lot) half += D.flare * d.half * (1 - smooth(Math.min(1, Math.max(0, (fromEnd - e.reach) / (D.flareLength * d.p.width)))));
          if (!e.paved) lift -= D.branchDrop * (1 - smooth(Math.min(1, Math.max(0, (fromEnd - e.reach - 1) / 4))));
        }
        return { half, lift };
      };
      // A loop takes a whole number of tiles, so the texture meets itself.
      const tile0 = tileR.length * (d.half / tileR.half) * D.tileStretch;
      const tile = d.loop ? len / Math.max(1, Math.round(len / tile0)) : tile0;
      const rings = new Map<number, { x: number; z: number; ax: number; az: number; half: number; lift: number }>();
      const ring = (s: number) => {
        let r = rings.get(s);
        if (!r) rings.set(s, (r = { ...d.track.at(s), ...shape(s) }));
        return r;
      };
      const sink = D.lift + D.edgeSink;
      const vert = (r: ReturnType<typeof ring>, x: number, y: number): V3 => {
        const o = (x / tileR.half) * r.half;
        const px = r.x + r.ax * o, pz = r.z + r.az * o;
        return [px, ground(px, pz) + r.lift - (1 - y / tileR.deck) * sink, pz];
      };
      const tex = look.texture;
      for (const seg of tileSegments(d.track.samples, from, to, tile)) {
        const A = ring(seg.a), B = ring(seg.b);
        if (!inRect(bounds, A.x, A.z, -A.half) && !inRect(bounds, B.x, B.z, -B.half)) continue;
        const ua = tileR.u[0] + (tileR.u[1] - tileR.u[0]) * seg.fa, ub = tileR.u[0] + (tileR.u[1] - tileR.u[0]) * seg.fb;
        for (const f of faces) {
          const aa = vert(A, f.a[0], f.a[1]), ab = vert(A, f.b[0], f.b[1]);
          const ba = vert(B, f.a[0], f.a[1]), bb = vert(B, f.b[0], f.b[1]);
          // The face's normal across the road (its slope over the true width), turned into the world.
          const dx = ((f.b[0] - f.a[0]) / tileR.half) * A.half, dy = ((f.b[1] - f.a[1]) / tileR.deck) * sink;
          const l = Math.hypot(dx, dy) || 1;
          const n: V3 = [(A.ax * -dy) / l, dx / l, (A.az * -dy) / l];
          out.tri(tex, aa, ab, ba, [ua, f.va], [ua, f.vb], [ub, f.va], n, tint);
          out.tri(tex, ab, bb, ba, [ua, f.vb], [ub, f.vb], [ub, f.va], n, tint);
        }
      }
    }

    for (const [tex, b] of out.buckets) {
      const map = kit.textures.get(tex);
      if (!map || !b.pos.length) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(b.nrm), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(b.uv), 2));
      g.setAttribute('color', new BufferAttribute(new Float32Array(b.col), 3));
      g.computeBoundingSphere();
      const mesh = new Mesh(g, materialFor(map));
      mesh.name = `roads:${tex}`;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Height of the road surface (asphalt, curb or sidewalk top) at (x, z), or null off the roads. */
  heightAt(x: number, z: number): number | null {
    return this.surface.heightAt(x, z);
  }

  dispose(): void {
    for (const m of this.group.children) if (m instanceof Mesh) m.geometry.dispose();
  }
}
