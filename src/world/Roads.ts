/**
 * Paved roads, built from the "Modular Roads" pack (see roadKit.ts and
 * RoadKitAssets.ts), draped a few centimetres over the terrain (the player
 * walks on the terrain underneath). Gravel and dirt paths stay painted into
 * the ground colour.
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
 *  - `markings: false` (lots, pads) and `driveway: true`: flat strips in the
 *    pack's plain asphalt and its concrete.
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
import { SurfaceGrid } from './surfaceGrid';
import { knotsFor, remap, tagFaces, tileSegments, type Knots, type KitMesh, type ProfileFace, type RoleFace } from './roadKit';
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

  /** A triangle facing `n` (wound to match). */
  tri(tex: string, a: V3, b: V3, c: V3, ua: UV, ub: UV, uc: UV, n: V3): void {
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
      bk.col.push(this.tint[0], this.tint[1], this.tint[2]);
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

function trackOf(pts: Vec2[]): Track {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const across = pts.map((_, i) => {
    const [ax, az] = pts[Math.max(0, i - 1)];
    const [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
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
    const isKit = (p: LevelPath) => !p.driveway && !p.culdesac && p.markings !== false;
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
      const decide = (s: number, f: RoleFace): Act => {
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
      sweep(r.tex, track, from, to, roadFaces, tapers.length ? shape : knots, r.tile, r.lift, knots.outer, asParent.length || asBranch.length ? decide : undefined, cuts);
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
      paint(bt, w0, w1, -bH + cw.edge, bH - cw.edge, paintLift, cw.bar, cw.gap);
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
      if (isKit(p) || p.culdesac) continue;
      const pts = resampleSpline(p.points, c.step);
      if (!pts.some(([x, z]) => inRect(bounds, x, z, -p.width))) continue;
      const half = p.width / 2;
      const u = p.driveway ? P.concreteU : P.plainU;
      const face: ProfileFace = { a: [-tileKnots.asphalt, P.deck], b: [tileKnots.asphalt, P.deck], ua: u[0], ub: u[1], v0: P.vMid, v1: P.vMid, n: [0, 1] };
      const track = trackOf(pts);
      sweep(c.textures.street, track, 0, track.length, [face], { asphalt: half, curb: half, outer: half }, P.length, p.driveway ? c.lift : liftFor(half), half);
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
