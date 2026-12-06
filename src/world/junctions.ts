/**
 * Road junctions, for the road builder (pure: no Three.js): where one road's
 * end lies on another road (a T: the parent runs on, the branch stops on it)
 * and where two roads simply continue one into the other. Works on resampled
 * centrelines; streets leave their parent straight and square (build-world),
 * so the pack's T piece fits.
 */
import type { Vec2 } from './levelTypes';

export interface JunctionLine {
  id: string;
  /** Resampled centreline. */
  pts: Vec2[];
  /** Half the asphalt width. */
  half: number;
  /** Sidewalk width (0 for none). */
  sidewalk: number;
}

export interface Junction {
  parent: string;
  branch: string;
  /** The branch meets the parent with its last point (else its first). */
  atEnd: boolean;
  /** Where the branch's centreline meets the parent's. */
  at: Vec2;
  /** Distance along the parent's centreline to `at`. */
  along: number;
  /** The parent's direction of travel there (unit). */
  tangent: Vec2;
  /** The branch's direction away from the parent (unit). */
  out: Vec2;
}

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const unit = (a: Vec2): Vec2 => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};

/** Nearest point on a polyline: the point, its distance, the unit tangent there, how far along the line it is, and the line's length. */
export function nearestOnLine(p: Vec2, pts: Vec2[]): { at: Vec2; d: number; t: Vec2; along: number; length: number } {
  let best = { at: pts[0], d: Infinity, t: [1, 0] as Vec2, along: 0 };
  let cum = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const ab = sub(b, a);
    const len = Math.hypot(ab[0], ab[1]);
    const u = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (len * len || 1e-9)));
    const at: Vec2 = [a[0] + ab[0] * u, a[1] + ab[1] * u];
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d < best.d) best = { at, d, t: unit(ab), along: cum + u * len };
    cum += len;
  }
  return { ...best, length: cum };
}

/** The point `dist` along a polyline from its start (or from its end). */
function along(pts: Vec2[], dist: number, fromEnd: boolean): Vec2 {
  const line = fromEnd ? [...pts].reverse() : pts;
  let left = dist;
  for (let i = 0; i < line.length - 1; i++) {
    const seg = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
    if (left <= seg) return [line[i][0] + ((line[i + 1][0] - line[i][0]) * left) / (seg || 1), line[i][1] + ((line[i + 1][1] - line[i][1]) * left) / (seg || 1)];
    left -= seg;
  }
  return line[line.length - 1];
}

/**
 * Every T: a road's end on another road's asphalt, clear of that road's own
 * ends by the branch's width, the branch leaving at a fair angle (not running
 * on along it).
 */
export function findJunctions(lines: JunctionLine[]): Junction[] {
  const out: Junction[] = [];
  const live = lines.filter((l) => l.pts.length >= 2);
  for (const b of live) {
    for (const atEnd of [false, true]) {
      const e = atEnd ? b.pts[b.pts.length - 1] : b.pts[0];
      for (const p of live) {
        if (p === b) continue;
        const hit = nearestOnLine(e, p.pts);
        const reach = b.half + b.sidewalk;
        if (hit.d > p.half || hit.along < reach || hit.length - hit.along < reach) continue;
        const dir = unit(sub(along(b.pts, p.half + p.sidewalk + 4, atEnd), hit.at));
        if (Math.abs(dot(dir, hit.t)) > 0.8) continue;
        out.push({ parent: p.id, branch: b.id, atEnd, at: hit.at, along: hit.along, tangent: hit.t, out: dir });
        break;
      }
    }
  }
  return out;
}

/** Whether a road's end (its last point, or its first) meets another road's end: the two run on, one into the other. */
export function continues(lines: JunctionLine[], line: JunctionLine, atEnd: boolean, tolerance = 1): boolean {
  const e = atEnd ? line.pts[line.pts.length - 1] : line.pts[0];
  return lines.some((o) => o !== line && o.pts.length >= 2 && [o.pts[0], o.pts[o.pts.length - 1]].some((q) => Math.hypot(q[0] - e[0], q[1] - e[1]) < tolerance));
}

/** A rounded curb corner at a T: an arc of `radius` tangent to the parent's and the branch's asphalt edges. */
export interface Corner {
  centre: Vec2;
  /** Where the two asphalt edges would meet (the square corner the arc rounds off). */
  corner: Vec2;
  /** Tangent points on the parent's and the branch's edges. */
  tp: Vec2;
  tb: Vec2;
  /** Angles (from the centre) of tp and tb, `a1` on the short way round from `a0`. */
  a0: number;
  a1: number;
}

/** The two corners of a T, for asphalt half-widths `parentHalf` and `branchHalf`. */
export function junctionCorners(j: Junction, parentHalf: number, branchHalf: number, radius: number): Corner[] {
  const db = j.out;
  let np: Vec2 = [-j.tangent[1], j.tangent[0]];
  if (dot(db, np) < 0) np = [-np[0], -np[1]];
  const nb: Vec2 = [-db[1], db[0]];
  const k = dot(db, np) || 1;
  return [-1, 1].map((s) => {
    const nbS: Vec2 = [nb[0] * s, nb[1] * s];
    const m = dot(nbS, np);
    const u = (parentHalf + radius - (branchHalf + radius) * m) / k;
    const centre: Vec2 = [j.at[0] + nbS[0] * (branchHalf + radius) + db[0] * u, j.at[1] + nbS[1] * (branchHalf + radius) + db[1] * u];
    const uk = (parentHalf - branchHalf * m) / k;
    const corner: Vec2 = [j.at[0] + nbS[0] * branchHalf + db[0] * uk, j.at[1] + nbS[1] * branchHalf + db[1] * uk];
    const tp: Vec2 = [centre[0] - np[0] * radius, centre[1] - np[1] * radius];
    const tb: Vec2 = [centre[0] - nbS[0] * radius, centre[1] - nbS[1] * radius];
    const a0 = Math.atan2(tp[1] - centre[1], tp[0] - centre[0]);
    let a1 = Math.atan2(tb[1] - centre[1], tb[0] - centre[0]);
    while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
    while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
    return { centre, corner, tp, tb, a0, a1 };
  });
}

/**
 * The corners of a T on a parent that curves: each corner fitted to the
 * parent's direction where its curb meets it (a few rounds of junctionCorners
 * against the tangent there), so the arc meets the parent's edge with no
 * wedge. The branch is taken as straight near the junction.
 */
export function cornersOnLine(j: Junction, parent: JunctionLine, branchHalf: number, radius: number, rounds = 4): Corner[] {
  return [0, 1].map((k) => {
    let jj = j;
    let c = junctionCorners(jj, parent.half, branchHalf, radius)[k];
    for (let r = 0; r < rounds; r++) {
      const hit = nearestOnLine(c.tp, parent.pts);
      // Where the branch's centreline crosses the parent's tangent line there.
      const t = hit.t;
      const den = j.out[0] * t[1] - j.out[1] * t[0];
      if (Math.abs(den) < 1e-6) break;
      const w = sub(hit.at, j.at);
      const u = (w[0] * t[1] - w[1] * t[0]) / den;
      jj = { ...j, at: [j.at[0] + j.out[0] * u, j.at[1] + j.out[1] * u], tangent: t };
      c = junctionCorners(jj, parent.half, branchHalf, radius)[k];
    }
    return c;
  });
}

/**
 * Where a street ends in a turnaround (a disc of `ringRadius` at `centre`),
 * leaving it along unit `dir`: rounded curb corners of `radius` tangent to the
 * disc's rim (tp) and to the street's asphalt edges (tb), and `start`, how far
 * from the centre the street's own asphalt begins (at tb).
 */
export function ringFillets(centre: Vec2, ringRadius: number, dir: Vec2, half: number, radius: number): { corners: Corner[]; start: number } {
  const v: Vec2 = [-dir[1], dir[0]];
  const start = Math.sqrt(Math.max(0, (ringRadius + radius) ** 2 - (half + radius) ** 2));
  const corners = [-1, 1].map((s) => {
    const c: Vec2 = [centre[0] + dir[0] * start + v[0] * s * (half + radius), centre[1] + dir[1] * start + v[1] * s * (half + radius)];
    const k = ringRadius / (ringRadius + radius);
    const tp: Vec2 = [centre[0] + (c[0] - centre[0]) * k, centre[1] + (c[1] - centre[1]) * k];
    const tb: Vec2 = [centre[0] + dir[0] * start + v[0] * s * half, centre[1] + dir[1] * start + v[1] * s * half];
    const a0 = Math.atan2(tp[1] - c[1], tp[0] - c[0]);
    let a1 = Math.atan2(tb[1] - c[1], tb[0] - c[0]);
    while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
    while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
    return { centre: c, corner: tb, tp, tb, a0, a1 };
  });
  return { corners, start };
}
