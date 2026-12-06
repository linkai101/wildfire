/**
 * The "Modular Roads" pack as the road builder uses it (pure: no Three.js).
 *
 * The pack's straight tile (Road1) is an extrusion: one cross-section run 12 m
 * along +z. `extractProfile` recovers that cross-section (its faces, with
 * their texture coordinates) so Roads.ts can bend it along any spline, the way
 * the pack's own curve pieces are the straight tile bent. Its other pieces (the
 * T junction, the dead end) are placed whole, their widths remapped with
 * `remap` so each arm matches the road it joins.
 *
 * Lateral knots: a tile's asphalt edge, the back of its curb and the back of
 * its sidewalk, as distances from the centreline.
 */

/** Non-indexed triangles: xyz positions, uv, xyz normals (3 vertices each). */
export interface KitMesh {
  pos: ArrayLike<number>;
  uv: ArrayLike<number>;
  nrm: ArrayLike<number>;
}

export interface Knots {
  asphalt: number;
  curb: number;
  outer: number;
}

/** One face of the cross-section, swept along the road: from profile point a to b, its u at each, v at the tile's start and end. */
export interface ProfileFace {
  a: [number, number];
  b: [number, number];
  ua: number;
  ub: number;
  v0: number;
  v1: number;
  /** Outward normal in the profile plane (x across, y up). */
  n: [number, number];
}

/** A triangle in the profile plane (an end face of the tile): x, y, u, v per vertex. */
export type CapTri = [number, number, number, number][];

export interface KitProfile {
  faces: ProfileFace[];
  /** End faces at the tile's start (facing back) and end (facing on). */
  capStart: CapTri[];
  capEnd: CapTri[];
  knots: Knots;
  /** Height of the asphalt above the tile's base. */
  deck: number;
  /** The tile's length (m). */
  length: number;
  /** Texture strips for plain asphalt (no lines) and concrete (the sidewalk's), as u ranges, and a v inside the tile. */
  plainU: [number, number];
  concreteU: [number, number];
  vMid: number;
}

const EPS = 1e-3;

/** The cross-section of a straight tile extruded along z. Bottom faces are dropped (they lie under the ground). */
export function extractProfile(m: KitMesh): KitProfile {
  const tris = m.pos.length / 9;
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 2; i < m.pos.length; i += 3) {
    zMin = Math.min(zMin, m.pos[i]);
    zMax = Math.max(zMax, m.pos[i]);
  }
  const groups = new Map<string, { pts: Map<string, { x: number; y: number; u: number; vAt: Map<boolean, number> }>; n: [number, number] }>();
  const capStart: CapTri[] = [];
  const capEnd: CapTri[] = [];
  for (let t = 0; t < tris; t++) {
    const vs = [0, 1, 2].map((k) => {
      const i = t * 3 + k;
      return { x: m.pos[i * 3], y: m.pos[i * 3 + 1], z: m.pos[i * 3 + 2], u: m.uv[i * 2], v: m.uv[i * 2 + 1] };
    });
    const nx = m.nrm[t * 9], ny = m.nrm[t * 9 + 1];
    if (ny < -0.5) continue;
    const atStart = vs.every((v) => Math.abs(v.z - zMin) < EPS);
    const atEnd = vs.every((v) => Math.abs(v.z - zMax) < EPS);
    if (atStart || atEnd) {
      (atStart ? capStart : capEnd).push(vs.map((v) => [v.x, v.y, v.u, v.v]));
      continue;
    }
    const xy = [...new Set(vs.map((v) => `${v.x.toFixed(3)},${v.y.toFixed(3)}`))].sort();
    if (xy.length !== 2) continue;
    const key = `${xy.join('|')}|${nx.toFixed(2)},${ny.toFixed(2)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { pts: new Map(), n: [nx, ny] }));
    for (const v of vs) {
      const k = `${v.x.toFixed(3)},${v.y.toFixed(3)}`;
      let p = g.pts.get(k);
      if (!p) g.pts.set(k, (p = { x: v.x, y: v.y, u: v.u, vAt: new Map() }));
      p.vAt.set(Math.abs(v.z - zMax) < EPS, v.v);
    }
  }
  const faces: ProfileFace[] = [];
  for (const g of groups.values()) {
    const [p, q] = [...g.pts.values()];
    if (!p || !q) continue;
    const v0 = p.vAt.get(false) ?? q.vAt.get(false);
    const v1 = p.vAt.get(true) ?? q.vAt.get(true);
    if (v0 === undefined || v1 === undefined) continue;
    faces.push({ a: [p.x, p.y], b: [q.x, q.y], ua: p.u, ub: q.u, v0, v1, n: g.n });
  }
  // Knots from the top faces: the widest is the asphalt; the highest the curb; the outermost reach the sidewalk's back.
  const tops = faces.filter((f) => f.n[1] > 0.5);
  if (!tops.length) throw new Error('Road tile has no top faces');
  const width = (f: ProfileFace) => Math.abs(f.b[0] - f.a[0]);
  const asphaltFace = tops.reduce((a, b) => (width(b) > width(a) ? b : a));
  const asphalt = Math.max(Math.abs(asphaltFace.a[0]), Math.abs(asphaltFace.b[0]));
  const deck = asphaltFace.a[1];
  const curbFace = tops.reduce((a, b) => (b.a[1] > a.a[1] ? b : a));
  const curb = Math.max(Math.abs(curbFace.a[0]), Math.abs(curbFace.b[0]));
  const outer = Math.max(...tops.map((f) => Math.max(Math.abs(f.a[0]), Math.abs(f.b[0]))));
  const walk = tops.filter((f) => Math.min(Math.abs(f.a[0]), Math.abs(f.b[0])) >= curb - EPS).sort((a, b) => b.a[0] - a.a[0])[0] ?? asphaltFace;
  // Plain asphalt: between the edge line and the centre line, clear of both.
  const [ul, ur] = [asphaltFace.ua, asphaltFace.ub].sort((a, b) => a - b);
  return {
    faces,
    capStart,
    capEnd,
    knots: { asphalt, curb, outer },
    deck,
    length: zMax - zMin,
    plainU: [ul + (ur - ul) * 0.14, ul + (ur - ul) * 0.4],
    concreteU: [Math.min(walk.ua, walk.ub), Math.max(walk.ua, walk.ub)],
    vMid: (asphaltFace.v0 + asphaltFace.v1) / 2,
  };
}

/** A road's knots: `half` of asphalt, then a curb (part of the sidewalk, as wide as the tile's at this scale) and the rest of the walk. */
export function knotsFor(half: number, sidewalk: number, tile: Knots): Knots {
  const curb = sidewalk > 0 ? Math.min(sidewalk * 0.4, ((tile.curb - tile.asphalt) * half) / tile.asphalt) : 0;
  return { asphalt: half, curb: half + curb, outer: half + Math.max(sidewalk, curb) };
}

/** A lateral offset in the tile (`from`) moved to the same place in a road (`to`): asphalt to asphalt, curb to curb, walk to walk. */
export function remap(v: number, from: Knots, to: Knots): number {
  const a = Math.abs(v);
  const s = Math.sign(v);
  let r: number;
  if (a <= from.asphalt) r = (a / from.asphalt) * to.asphalt;
  else if (a <= from.curb) r = to.asphalt + ((a - from.asphalt) / (from.curb - from.asphalt || 1)) * (to.curb - to.asphalt);
  else r = to.curb + ((a - from.curb) / (from.outer - from.curb || 1)) * (to.outer - to.curb);
  return s * r;
}

/**
 * The segments of a stretch [from, to] of a road, for tiles of length `tile`
 * laid from s = 0: cut at every sample in `samples` and at each tile boundary.
 * Each end carries `f`, its fraction through the segment's tile (a boundary
 * is f = 1 for the tile before it and f = 0 for the one after).
 */
export function tileSegments(samples: number[], from: number, to: number, tile: number): { a: number; b: number; fa: number; fb: number }[] {
  const cuts = new Set<number>([from, to]);
  for (const s of samples) if (s > from && s < to) cuts.add(s);
  for (let k = Math.ceil(from / tile); k * tile < to; k++) if (k * tile > from) cuts.add(k * tile);
  const ss = [...cuts].sort((x, y) => x - y);
  const out: { a: number; b: number; fa: number; fb: number }[] = [];
  for (let i = 0; i < ss.length - 1; i++) {
    const a = ss[i], b = ss[i + 1];
    const k = Math.floor((a + b) / 2 / tile);
    out.push({ a, b, fa: a / tile - k, fb: b / tile - k });
  }
  return out;
}

/** What a face of the cross-section is: an edge-line strip, a plain lane, the centre-line strip, or curb and sidewalk. */
export type FaceRole = 'edge' | 'lane' | 'centre' | 'walk';

export interface RoleFace extends ProfileFace {
  role: FaceRole;
  /** Which side of the centreline (-1, +1; the asphalt's strips each lie on one side). */
  side: number;
  /** A u with no paint, matching the asphalt next to the strip (for strips whose paint is left out). */
  plainU: number;
}

/**
 * The cross-section with its asphalt deck cut into strips: the edge-line strip
 * on each side (`edge` m wide, in tile metres), the centre-line strip (`centre`
 * m each side of the middle) and the lanes between, plus the curb and sidewalk
 * faces. Lets the builder leave a road's painted lines out where they should
 * break (a side street's mouth, a crosswalk).
 */
export function tagFaces(p: KitProfile, edge: number, centre: number): RoleFace[] {
  const a = p.knots.asphalt;
  const out: RoleFace[] = [];
  for (const f of p.faces) {
    const isDeck = f.n[1] > 0.5 && Math.abs(f.a[1] - p.deck) < 1e-3 && Math.min(f.a[0], f.b[0]) < 0 && Math.max(f.a[0], f.b[0]) > 0;
    if (!isDeck) {
      const mid = (f.a[0] + f.b[0]) / 2;
      const walk = Math.min(Math.abs(f.a[0]), Math.abs(f.b[0])) >= a - 1e-3;
      out.push({ ...f, role: walk ? 'walk' : 'lane', side: Math.sign(mid) || 1, plainU: (f.ua + f.ub) / 2 });
      continue;
    }
    // u at x along the deck (linear between its two ends).
    const uAt = (x: number) => f.ua + ((x - f.a[0]) / (f.b[0] - f.a[0])) * (f.ub - f.ua);
    const cuts: [number, number, FaceRole, number][] = [
      // from, to, role, side
      [-a, -a + edge, 'edge', -1],
      [-a + edge, -centre, 'lane', -1],
      [-centre, 0, 'centre', -1],
      [0, centre, 'centre', 1],
      [centre, a - edge, 'lane', 1],
      [a - edge, a, 'edge', 1],
    ];
    // Plain u: the middle of the strip's lane, clear of both lines even with texture filtering at a distance.
    for (const [x0, x1, role, side] of cuts)
      out.push({ a: [x0, f.a[1]], b: [x1, f.a[1]], ua: uAt(x0), ub: uAt(x1), v0: f.v0, v1: f.v1, n: f.n, role, side, plainU: uAt((side * a) / 2) });
  }
  return out;
}
