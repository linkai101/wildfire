/**
 * The fire lookout tower's structure, in tower space (metres, origin at the
 * ground in the middle, +Y up, +Z the front). Pure: no Three.js. The mesh
 * (buildings.ts) and the colliders (`lookoutCollision`) are both built from
 * this layout, so what you see is what you walk on.
 *
 * Frame: four legs leaning in from concrete piers to the deck, a girt round
 * each bay level, X braces in every bay face except the front's bottom bay
 * (the way in, with knee braces).
 *
 * Stair: a square spiral inside the frame. One flight per bay runs along a
 * face, from corner to corner, with a landing at each corner: up the right
 * face from the front, across the back, down the left, and along the front,
 * beside the cab, up through an opening in the catwalk. For now it is
 * scenery: invisible colliders shut its foot and its head, and interactions take
 * the player up and down (scripts/build-world.ts).
 *
 * Cab: most of the deck, with a catwalk all round it; walls below the sills,
 * an open window band (its colliders stand in for the glass), and a door in
 * the front's corner, standing open against the side wall.
 */
import type { Config } from '../../config';
import type { ColliderShape } from '../../physics/shapes';

export type LookoutConfig = Config['buildings']['lookout'];
export type V3 = [number, number, number];

/** A straight timber from a to b with a square section. */
export interface Member {
  a: V3;
  b: V3;
  size: number;
  kind: 'leg' | 'girt' | 'brace' | 'joist';
}

/** An axis-aligned box. */
export interface Box {
  min: V3;
  max: V3;
}

export interface Flight {
  /** Middle of the bottom and top edges of the run, at the floor each leaves from and arrives on. */
  from: V3;
  to: V3;
  /** Unit direction of the run (along X or Z) and the unit direction out toward the face it runs along. */
  dir: [number, number];
  out: [number, number];
  /** Clear width between the handrails (m). */
  width: number;
  risers: number;
  riser: number;
  /** Horizontal depth of each tread (m); a flight has risers - 1 treads, the last riser lands on the floor above. */
  going: number;
}

/** A guard rail: its foot runs from a to b on the walking surface, `height` up. */
export interface Rail {
  a: V3;
  b: V3;
  height: number;
}

export interface LookoutLayout {
  piers: Box[];
  members: Member[];
  flights: Flight[];
  landings: Box[];
  /** The catwalk floor (and the cab's), round the stair opening. */
  deck: Box[];
  /** The opening in the catwalk over the top flight (deck thickness); the player is stopped at its edge by `hatchBlock`. */
  hatch: Box;
  /** The collider that keeps the player from walking down the stair. */
  hatchBlock: Box;
  /** The invisible block over the foot of the stair (`gateBlock` tall, `gateDepth` up the flight; nothing is drawn). */
  gate: Box;
  rails: Rail[];
  /** The cab's outline (deck to the top of its walls). */
  cab: Box;
  /** Its walls as blocks: the window band is open, so these stand in for the glass; the front has the doorway. */
  cabWalls: Box[];
  /** The doorway (in the wall `door.wall`), its centre on the floor, the way out through it, and the door standing open. */
  doorway: Box;
  doorCentre: [number, number];
  doorOut: [number, number];
  doorLeaf: Box;
  /** The cab's drawn shell (cabFrame below). */
  frame: CabFrame;
  /** The cab's ceiling (a slab over the inside of the walls). */
  ceiling: Box;
  /** The roof: the eave slab, and the hipped pyramid on it (eave half-width, its base and apex heights). */
  roof: { slab: Box; half: number; base: number; apex: number };
  /** Half-width of the frame at height y. */
  halfAt(y: number): number;
}

/** Corners in the order the stair climbs past them: front right, back right, back left, front left. */
const CORNERS: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];

const v = (x: number, y: number, z: number): V3 => [x, y, z];

/**
 * The cab's shell as boxes, laid out on an even grid of window bays with no
 * two pieces overlapping: lower walls (planks) below the sills, sill ledges,
 * corner posts and mullions between the bays, the head beam over the
 * windows, and in the door's bay solid wall each side of the door and over
 * it, with a casing round the opening.
 */
export interface CabFrame {
  walls: Box[];
  sills: Box[];
  posts: Box[];
  heads: Box[];
  casing: Box[];
  /** A pane in every window bay (thin boxes on the wall's centre plane), drawn see-through. */
  glass: Box[];
}

export type CabWall = 'front' | 'right' | 'back' | 'left';
const QUARTERS: Record<CabWall, number> = { front: 0, right: 1, back: 2, left: 3 };

/** Turn a box a quarter turn at a time about Y, carrying the front (+Z) to the right (+X): (x, z) -> (z, -x). */
export function turnBox(b: Box, quarters: number): Box {
  let r = b;
  for (let i = 0; i < ((quarters % 4) + 4) % 4; i++) r = { min: v(r.min[2], r.min[1], -r.max[0]), max: v(r.max[2], r.max[1], -r.min[0]) };
  return r;
}
const turnXZ = ([x, z]: [number, number], quarters: number): [number, number] => {
  let r: [number, number] = [x, z];
  for (let i = 0; i < ((quarters % 4) + 4) % 4; i++) r = [r[1], -r[0]];
  return r;
};

/** Bay boundaries along a side, from -cabHalf to +cabHalf. */
export function cabBayEdges(c: LookoutConfig): number[] {
  return Array.from({ length: c.windowBays + 1 }, (_, i) => -c.cabHalf + (2 * c.cabHalf * i) / c.windowBays);
}

/** Which corner the door hangs at: -1 (the -X end bay), 1 (the +X end bay), or 0 (a middle bay: centred). */
export function doorHinge(c: LookoutConfig): -1 | 0 | 1 {
  return c.door.bay === 0 ? -1 : c.door.bay === c.windowBays - 1 ? 1 : 0;
}

/**
 * A sill (in tower space) on one of `bare` walls loses its ledge inside: it stops at the wall's inner face, `inner`
 * from the middle (the lip outside stays).
 */
function bareSill(b: Box, bare: readonly CabWall[], inner: number): Box {
  const r: Box = { min: [...b.min] as V3, max: [...b.max] as V3 };
  // Which wall a sill is on: the axis it is thin across, and the side.
  const across = b.max[0] - b.min[0] < b.max[2] - b.min[2] ? 0 : 2;
  const side = b.min[across] + b.max[across] > 0 ? 1 : -1;
  const wall: CabWall = across === 0 ? (side > 0 ? 'right' : 'left') : side > 0 ? 'front' : 'back';
  if (!bare.includes(wall)) return b;
  if (side > 0) r.min[across] = Math.max(r.min[across], inner);
  else r.max[across] = Math.min(r.max[across], -inner);
  return r;
}

function cabFrame(c: LookoutConfig, d0: number, d1: number): CabFrame {
  const H = c.deckHeight, ch = c.cabHalf, t = c.interior.wall, f = c.frame;
  const inner = ch - t;
  const sill = H + c.cabWall;
  const sillTop = sill + f.sillThick;
  const head = sill + c.windowHeight;
  const top = head + f.head;
  const edges = cabBayEdges(c);
  const [b0, b1] = [edges[c.door.bay], edges[c.door.bay + 1]];
  const p = f.post / 2;
  const hinge = doorHinge(c);
  const walls: Box[] = [], sills: Box[] = [], posts: Box[] = [], heads: Box[] = [], casing: Box[] = [];
  const keep = (b: Box) => b.max[0] - b.min[0] > 1e-6 && b.max[1] - b.min[1] > 1e-6 && b.max[2] - b.min[2] > 1e-6;
  // The four sides in one frame: front (+Z) and back run the full width, the sides fit between them.
  const span = (z0: number, z1: number, x0: number, x1: number, y0: number, y1: number, side: 'x' | 'z'): Box =>
    side === 'z' ? { min: v(x0, y0, z0), max: v(x1, y1, z1) } : { min: v(z0, y0, x0), max: v(z1, y1, x1) };
  for (const sgn of [1, -1]) {
    // Front/back (along X), then right/left (along Z) between them.
    const fz: [number, number] = sgn > 0 ? [inner, ch] : [-ch, -inner];
    const front = sgn > 0;
    const runs: [number, number][] = front ? [[-ch, b0 - p], [b1 + p, ch]] : [[-ch, ch]];
    for (const [x0, x1] of runs) walls.push(span(fz[0], fz[1], x0, x1, H, sill, 'z'));
    heads.push(span(fz[0], fz[1], -ch, ch, head, top, 'z'));
    const sz: [number, number] = sgn > 0 ? [inner - f.sillDepth, ch + f.sillLip] : [-ch - f.sillLip, -inner + f.sillDepth];
    for (const [x0, x1] of front ? [[-ch - f.sillLip, b0 - p], [b1 + p, ch + f.sillLip]] : [[-ch - f.sillLip, ch + f.sillLip]]) sills.push(span(sz[0], sz[1], x0, x1, sill, sillTop, 'z'));
    const fx: [number, number] = sgn > 0 ? [inner, ch] : [-ch, -inner];
    walls.push(span(fx[0], fx[1], -inner, inner, H, sill, 'x'));
    heads.push(span(fx[0], fx[1], -inner, inner, head, top, 'x'));
    const sx: [number, number] = sgn > 0 ? [inner - f.sillDepth, ch + f.sillLip] : [-ch - f.sillLip, -inner + f.sillDepth];
    // The side the door stands open against: its ledge stops short of the door.
    const sillEnd = hinge === sgn ? inner - c.door.width - 0.04 : inner - f.sillDepth;
    sills.push(span(sx[0], sx[1], -inner + f.sillDepth, sillEnd, sill, sillTop, 'x'));
  }
  // Corner posts, and a mullion at every bay edge between them (centred on the wall, a little proud of both faces).
  const k = f.corner;
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    // At the door's corner, the corner post is the hinge jamb: the wall's thickness, floor to head.
    if (z > 0 && x === hinge) posts.push({ min: v(x > 0 ? inner : -ch, H, inner), max: v(x > 0 ? ch : -inner, head, ch) });
    else posts.push({ min: v(x > 0 ? ch - k : -ch, sillTop, z > 0 ? ch - k : -ch), max: v(x > 0 ? ch : -ch + k, head, z > 0 ? ch : -ch + k) });
  }
  const mid = ch - t / 2, d = t / 2 + 0.01;
  for (const e of edges.slice(1, -1)) {
    for (const sgn of [1, -1]) {
      const doorEdge = sgn > 0 && (e === b0 || e === b1);
      posts.push({ min: v(e - p, doorEdge ? H : sillTop, sgn * mid - d), max: v(e + p, head, sgn * mid + d) });
      posts.push({ min: v(sgn * mid - d, sillTop, e - p), max: v(sgn * mid + d, head, e + p) });
    }
  }
  // The door's bay: solid wall each side of the door and over it, and a casing.
  const dh = H + c.door.height;
  if (hinge !== -1) walls.push({ min: v(b0 + p, H, inner), max: v(d0, head, ch) });
  if (hinge !== 1) walls.push({ min: v(d1, H, inner), max: v(b1 - p, head, ch) });
  walls.push({ min: v(d0, dh, inner), max: v(d1, head, ch) });
  // A casing round the opening, inside and out (none on the hinge side at a corner: the jamb is the wall's end).
  const cw = 0.06, cd = 0.015;
  for (const z of [[inner - cd, inner], [ch, ch + cd]]) {
    if (hinge !== -1) casing.push({ min: v(d0 - cw, H, z[0]), max: v(d0, dh + cw, z[1]) });
    if (hinge !== 1) casing.push({ min: v(d1, H, z[0]), max: v(d1 + cw, dh + cw, z[1]) });
    casing.push({ min: v(d0, dh, z[0]), max: v(d1, dh + cw, z[1]) });
  }
  // Window panes: each bay between its posts (corner post, mullion or hinge jamb), sill to head; none in the door's bay.
  const glass: Box[] = [];
  const pane = 0.012;
  for (const [side, sgn] of [['z', 1], ['z', -1], ['x', 1], ['x', -1]] as const) {
    for (let i = 0; i < c.windowBays; i++) {
      if (side === 'z' && sgn > 0 && i === c.door.bay) continue;
      // At each end of the wall: the corner post, or for the side wall at the door's corner, the hinge jamb.
      const endGap = (end: number) => (side === 'x' && sgn === hinge && end > 0 ? t : k);
      const u0 = i === 0 ? -ch + endGap(-1) : edges[i] + p;
      const u1 = i === c.windowBays - 1 ? ch - endGap(1) : edges[i + 1] - p;
      glass.push(span(sgn * mid - pane / 2, sgn * mid + pane / 2, u0, u1, sillTop, head, side));
    }
  }
  return { walls: walls.filter(keep), sills: sills.filter(keep), posts, heads, casing, glass };
}

export function lookoutLayout(c: LookoutConfig): LookoutLayout {
  const H = c.deckHeight;
  const under = H - c.deckThickness;
  const halfAt = (y: number) => c.baseHalf + ((c.topHalf - c.baseHalf) * y) / H;
  const bay = H / c.bays;

  // ---- frame
  const piers: Box[] = CORNERS.map(([sx, sz]) => {
    const x = sx * c.baseHalf, z = sz * c.baseHalf, p = c.pier.half;
    return { min: v(x - p, -c.pier.below, z - p), max: v(x + p, c.pier.above, z + p) };
  });
  const members: Member[] = [];
  const at = ([sx, sz]: [number, number], y: number): V3 => [sx * halfAt(y), y, sz * halfAt(y)];
  for (const k of CORNERS) members.push({ a: at(k, c.pier.above), b: at(k, under), size: c.leg, kind: 'leg' });
  // ---- stair
  const s = c.stairOffset;
  const w = c.stairWidth;
  const run = 2 * s - w;
  const risers = Math.max(2, Math.round(bay / c.riser));
  const riser = bay / risers;
  const going = run / (risers - 1);
  const flights: Flight[] = [];
  const landings: Box[] = [];
  const rails: Rail[] = [];
  /** Height of the walking line (through the tread nosings) at distance d up flight f. */
  const walkY = (f: Flight, d: number) => f.from[1] + f.riser + (d / going) * f.riser;
  const pointOn = (f: Flight, d: number, across: number): V3 => [
    f.from[0] + f.dir[0] * d + f.out[0] * across,
    walkY(f, d),
    f.from[2] + f.dir[1] * d + f.out[1] * across,
  ];
  for (let k = 0; k < c.bays; k++) {
    const A = CORNERS[k % 4], B = CORNERS[(k + 1) % 4];
    const dir: [number, number] = [Math.sign(B[0] - A[0]), Math.sign(B[1] - A[1])];
    // The face the flight runs along is the coordinate its two corners share.
    const out: [number, number] = dir[0] === 0 ? [A[0], 0] : [0, A[1]];
    const y0 = k * bay;
    const f: Flight = {
      from: v(A[0] * s + (dir[0] * w) / 2, y0, A[1] * s + (dir[1] * w) / 2),
      to: v(B[0] * s - (dir[0] * w) / 2, y0 + bay, B[1] * s - (dir[1] * w) / 2),
      dir, out, width: w, risers, riser, going,
    };
    flights.push(f);
    // Handrails both sides, from the first nosing to the top (the opening in the catwalk is long enough to clear them).
    for (const side of [-1, 1]) rails.push({ a: pointOn(f, 0, (side * w) / 2), b: pointOn(f, run, (side * w) / 2), height: c.railHeight });
    if (k > 0) {
      // A landing in the corner, guarded on its two outer sides.
      const [cx, cz] = A;
      const y = y0;
      landings.push({ min: v(cx * s - w / 2, y - 0.12, cz * s - w / 2), max: v(cx * s + w / 2, y, cz * s + w / 2) });
      const o = s + w / 2;
      rails.push({ a: v(cx * o, y, cz * (s - w / 2)), b: v(cx * o, y, cz * (s + w / 2)), height: c.railHeight });
      rails.push({ a: v(cx * (s - w / 2), y, cz * o), b: v(cx * (s + w / 2), y, cz * o), height: c.railHeight });
      // Joists from the landing out to the girts.
      const jy = y - 0.12 - c.joist / 2;
      members.push({ a: v(cx * o, jy, cz * s), b: v(cx * halfAt(jy), jy, cz * s), size: c.joist, kind: 'joist' });
      members.push({ a: v(cx * s, jy, cz * o), b: v(cx * s, jy, cz * halfAt(jy)), size: c.joist, kind: 'joist' });
    }
  }

  // ---- catwalk and the opening over the stair
  const top = flights[flights.length - 1];
  const along1 = top.to[0] * top.dir[0] + top.to[2] * top.dir[1];
  // Long enough that the handrails come up through it, not through the deck.
  const along0 = along1 - Math.min(run, ((c.railHeight + c.deckThickness + 0.05) * going) / riser);
  const sign = top.out[0] + top.out[1];
  const across = [sign * (s - w / 2), sign * (s + w / 2)].sort((a, b) => a - b);
  const alongR = [along0 * (top.dir[0] + top.dir[1]), along1 * (top.dir[0] + top.dir[1])].sort((a, b) => a - b);
  const xR = top.dir[0] !== 0 ? alongR : across;
  const zR = top.dir[0] !== 0 ? across : alongR;
  const hatch: Box = { min: v(xR[0], under, zR[0]), max: v(xR[1], H, zR[1]) };
  const hatchBlock: Box = { min: v(xR[0], under, zR[0]), max: v(xR[1], H + c.hatchBlock, zR[1]) };

  // ---- frame girts and braces (after the stair, which decides where the frame stays open)
  // Bay levels: the piers' tops, each landing level, and under the deck.
  const levels = [c.pier.above, ...Array.from({ length: c.bays - 1 }, (_, i) => (i + 1) * bay), under - c.girt / 2];
  // The top flight runs along one face and comes up through the deck there: that face's top bay has no
  // braces, and its top girt stops short of the stair (the deck's edge beam carries the catwalk).
  const topFace = (c.bays - 1) % 4;
  const [openLo, openHi] = [Math.min(along0, along1) * (top.dir[0] + top.dir[1]), Math.max(along0, along1) * (top.dir[0] + top.dir[1])].sort((a, b) => a - b);
  for (let l = 1; l < levels.length; l++) {
    for (let i = 0; i < 4; i++) {
      const a = at(CORNERS[i], levels[l]), b = at(CORNERS[(i + 1) % 4], levels[l]);
      if (l === levels.length - 1 && i === topFace) {
        // Keep only the stretches clear of the stair, along the face's direction.
        const k = top.dir[0] !== 0 ? 0 : 2;
        const lo = openLo - 0.45, hi = openHi + 0.1;
        const [ua, ub] = [a[k], b[k]];
        const piece = (u0: number, u1: number) => {
          if (u1 - u0 < 0.3) return;
          const p0: V3 = [...a], p1: V3 = [...b];
          p0[k] = u0;
          p1[k] = u1;
          members.push({ a: p0, b: p1, size: c.girt, kind: 'girt' });
        };
        const [u0, u1] = [Math.min(ua, ub), Math.max(ua, ub)];
        piece(u0, Math.min(u1, lo));
        piece(Math.max(u0, hi), u1);
        continue;
      }
      members.push({ a, b, size: c.girt, kind: 'girt' });
    }
  }
  const front = (i: number) => CORNERS[i][1] === 1 && CORNERS[(i + 1) % 4][1] === 1;
  for (let l = 0; l < levels.length - 1; l++) {
    for (let i = 0; i < 4; i++) {
      const p = CORNERS[i], q = CORNERS[(i + 1) % 4];
      const y0 = levels[l], y1 = levels[l + 1];
      if (l === 0 && front(i)) {
        // The way in: no X, only knee braces from the legs up to the girt.
        const knee = Math.min(1.1, (y1 - y0) / 3);
        for (const [m, n] of [[p, q], [q, p]] as const) {
          const a = at(m, y1 - knee);
          const top = at(m, y1);
          const toward = at(n, y1);
          const t = knee / Math.hypot(toward[0] - top[0], toward[2] - top[2]);
          members.push({ a, b: [top[0] + (toward[0] - top[0]) * t, y1, top[2] + (toward[2] - top[2]) * t], size: c.brace, kind: 'brace' });
        }
        continue;
      }
      if (l === levels.length - 2 && i === topFace) continue;
      members.push({ a: at(p, y0), b: at(q, y1), size: c.brace, kind: 'brace' });
      members.push({ a: at(q, y0), b: at(p, y1), size: c.brace, kind: 'brace' });
    }
  }

  const D = c.deckHalf;
  // The deck in four pieces round the opening.
  const [hx0, hz0, hx1, hz1] = [hatch.min[0], hatch.min[2], hatch.max[0], hatch.max[2]];
  const deck: Box[] = [
    { min: v(-D, under, -D), max: v(D, H, hz0) },
    { min: v(-D, under, hz1), max: v(D, H, D) },
    { min: v(-D, under, hz0), max: v(hx0, H, hz1) },
    { min: v(hx1, under, hz0), max: v(D, H, hz1) },
  ].filter((b) => b.max[0] - b.min[0] > 1e-6 && b.max[2] - b.min[2] > 1e-6);
  rails.push(
    { a: v(-D, H, D), b: v(D, H, D), height: c.railHeight },
    { a: v(D, H, D), b: v(D, H, -D), height: c.railHeight },
    { a: v(D, H, -D), b: v(-D, H, -D), height: c.railHeight },
    { a: v(-D, H, -D), b: v(-D, H, D), height: c.railHeight },
  );
  // Guard rails round the opening: across its low end and along its outer side (just outside the stair's own handrail).
  // Its top end is open: that is where the stair arrives (closed for now by hatchBlock).
  {
    const at = (along: number, acrossV: number): V3 => (top.dir[0] !== 0 ? v(along, H, acrossV) : v(acrossV, H, along));
    const a0 = along0 * (top.dir[0] + top.dir[1]), a1 = along1 * (top.dir[0] + top.dir[1]);
    const outer = sign * (s + w / 2 + 0.08);
    rails.push({ a: at(a0, sign * (s - w / 2)), b: at(a0, outer), height: c.railHeight }, { a: at(a0, outer), b: at(a1, outer), height: c.railHeight });
  }
  // Joists under the deck, parallel to the top flight, clear of the stair.
  for (const t of [-0.95, -0.5, 0, 0.5, 0.95]) {
    const acrossAt = t * (D - 0.15);
    if (acrossAt > across[0] - 0.1 && acrossAt < across[1] + 0.1) continue;
    const y = under - c.joist / 2;
    members.push(top.dir[0] !== 0
      ? { a: v(-D, y, acrossAt), b: v(D, y, acrossAt), size: c.joist, kind: 'joist' }
      : { a: v(acrossAt, y, -D), b: v(acrossAt, y, D), size: c.joist, kind: 'joist' });
  }
  // The block over the foot of the stair: from just in front of the first riser `gateDepth` up the
  // flight, a little wider than the stair, `gateBlock` tall (no way round, over or onto it).
  const f0 = flights[0];
  const g0 = -0.05, g1 = Math.min(c.gateDepth, f0.going * (f0.risers - 1));
  const gc: V3 = [f0.from[0] + f0.dir[0] * (g0 + g1) / 2, 0, f0.from[2] + f0.dir[1] * (g0 + g1) / 2];
  const half = w / 2 + c.gateWiden;
  const gx = Math.abs(f0.out[0]) * half + Math.abs(f0.dir[0]) * (g1 - g0) / 2;
  const gz = Math.abs(f0.out[1]) * half + Math.abs(f0.dir[1]) * (g1 - g0) / 2;
  const gate: Box = { min: v(gc[0] - gx, 0, gc[2] - gz), max: v(gc[0] + gx, c.gateBlock, gc[2] + gz) };

  const ch = c.cabHalf;
  const t = c.interior.wall;
  // Ceiling over the cab, then the roof on top of the window heads, overhanging the catwalk.
  const ceilingY = H + c.interior.ceiling;
  const ceiling: Box = { min: v(-(ch - t), ceilingY, -(ch - t)), max: v(ch - t, ceilingY + 0.06, ch - t) };
  const roofBase = Math.max(H + c.cabWall + c.windowHeight + c.frame.head, ceilingY + 0.06);
  const roofHalf = c.deckHalf * c.roofOverhang;
  const roof = {
    slab: { min: v(-roofHalf, roofBase, -roofHalf), max: v(roofHalf, roofBase + c.roofThickness, roofHalf) } as Box,
    half: roofHalf,
    base: roofBase + c.roofThickness,
    apex: roofBase + c.roofThickness + c.roofRise,
  };
  const cabTop = H + c.cabWall + c.windowHeight + c.frame.head;
  const cab: Box = { min: v(-ch, H, -ch), max: v(ch, cabTop, ch) };
  const edges = cabBayEdges(c);
  // In an end bay the door hangs at the corner; otherwise it is centred in its bay.
  const hinge = doorHinge(c);
  const centre = (edges[c.door.bay] + edges[c.door.bay + 1]) / 2;
  const d0 = hinge === -1 ? -(ch - t) : hinge === 1 ? ch - t - c.door.width : centre - c.door.width / 2;
  const d1 = d0 + c.door.width;
  // Laid out with the door in the front wall, then turned onto its wall.
  const q = QUARTERS[c.door.wall];
  const doorway: Box = { min: v(d0, H, ch - t), max: v(d1, H + c.door.height, ch) };
  const cabWalls: Box[] = [
    { min: v(-ch, H, -ch), max: v(ch, cabTop, -ch + t) },
    { min: v(-ch, H, -ch), max: v(-ch + t, cabTop, ch) },
    { min: v(ch - t, H, -ch), max: v(ch, cabTop, ch) },
    { min: v(-ch, H, ch - t), max: v(d0, cabTop, ch) },
    { min: v(d1, H, ch - t), max: v(ch, cabTop, ch) },
    { min: v(d0, H + c.door.height, ch - t), max: v(d1, cabTop, ch) },
  ];
  // The door stands open: at a corner, flat against the side wall; in a middle bay, square to the wall on its hinge side.
  const leaf = 0.05, inner = ch - t, dh = H + c.door.height - 0.02;
  const doorLeaf: Box =
    hinge === -1 ? { min: v(-inner, H, inner - c.door.width), max: v(-inner + leaf, dh, inner) }
    : hinge === 1 ? { min: v(inner - leaf, H, inner - c.door.width), max: v(inner, dh, inner) }
    : { min: v(d0 + 0.02, H, inner - c.door.width + 0.04), max: v(d0 + 0.02 + leaf, dh, inner) };
  const fr = cabFrame(c, d0, d1);
  const turn = (bs: Box[]) => bs.map((b) => turnBox(b, q));
  const frame: CabFrame = { walls: turn(fr.walls), sills: turn(fr.sills).map((b) => bareSill(b, c.frame.bareWalls, inner)), posts: turn(fr.posts), heads: turn(fr.heads), casing: turn(fr.casing), glass: turn(fr.glass) };
  return {
    piers, members, flights, landings, deck, hatch, hatchBlock, gate, rails, cab,
    cabWalls: turn(cabWalls), doorway: turnBox(doorway, q), doorCentre: turnXZ([(d0 + d1) / 2, ch - t / 2], q), doorOut: turnXZ([0, 1], q),
    doorLeaf: turnBox(doorLeaf, q), frame, halfAt, ceiling, roof,
  };
}

export type FurnitureKind = LookoutConfig['interior']['furniture'][number]['kind'];

/** The cab's furniture in tower space, each with its bounding box (standing on the deck). */
export function cabFurniture(c: LookoutConfig): { kind: FurnitureKind; box: Box }[] {
  return c.interior.furniture.map((f) => {
    const [w, h, d] = f.size;
    return { kind: f.kind, box: { min: v(f.at[0] - w / 2, c.deckHeight, f.at[1] - d / 2), max: v(f.at[0] + w / 2, c.deckHeight + h, f.at[1] + d / 2) } };
  });
}

/** Furniture collision: boxes, the fire finder's pedestal table as a cylinder; the rug is walked on. */
export function cabFurnitureCollision(c: LookoutConfig): ColliderShape[] {
  return cabFurniture(c).flatMap(({ kind, box }): ColliderShape[] => {
    if (kind === 'rug') return [];
    if (kind === 'firefinder') {
      // Taller than drawn: too tall to jump onto.
      const r = (box.max[0] - box.min[0]) / 2, hh = Math.max(box.max[1] - box.min[1], c.interior.blockHeight) / 2;
      return [{ kind: 'cylinder', center: [(box.min[0] + box.max[0]) / 2, box.min[1] + hh, (box.min[2] + box.max[2]) / 2], radius: r, halfHeight: hh }];
    }
    return [boxShape(box)];
  });
}

// ---------------------------------------------------------------- collision

/** The 8 corners of a member's box (a convex hull). */
export function memberCorners(a: V3, b: V3, size: number): number[] {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const n = [d[0] / len, d[1] / len, d[2] / len];
  // Two unit vectors across the member.
  const ref = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let u = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]];
  const ul = Math.hypot(u[0], u[1], u[2]);
  u = u.map((x) => x / ul);
  const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const h = size / 2;
  const pts: number[] = [];
  for (const p of [a, b]) for (const su of [-h, h]) for (const sw of [-h, h]) pts.push(p[0] + u[0] * su + w[0] * sw, p[1] + u[1] * su + w[1] * sw, p[2] + u[2] * su + w[2] * sw);
  return pts;
}

const boxShape = (b: Box): ColliderShape => ({
  kind: 'box',
  center: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2],
  half: [(b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2],
});

/** How thick the stair's walking slab is under its top edge, and the rails' collision thickness (m). */
const RAMP_DEPTH = 0.25;
const RAIL_THICKNESS = 0.08;

/**
 * Simplified collision in tower space: each frame member as its own box
 * hull; each flight as a sloped slab through its tread nosings (smooth to
 * walk, no step snagging); landings, deck pieces, cab walls and door as boxes;
 * every guard rail as a thin wall from the walking surface to its top (on the
 * catwalk, `catwalkBlock` tall, so no one jumps off); the block over the
 * stair foot.
 */
export function lookoutCollision(l: LookoutLayout, blocks: { catwalk: number; furniture: number }): ColliderShape[] {
  const catwalkBlock = blocks.catwalk;
  const deckY = l.deck[0].max[1];
  const shapes: ColliderShape[] = [];
  for (const p of l.piers) shapes.push(boxShape(p));
  for (const m of l.members) shapes.push({ kind: 'hull', points: memberCorners(m.a, m.b, m.size) });
  for (const f of l.flights) {
    const half = f.width / 2;
    const pts: number[] = [];
    const run = f.going * (f.risers - 1);
    // Bottom edge: a full riser up from the floor (autostep takes it); top edge: level with the floor above.
    for (const [d, yTop, yBot] of [[0, f.from[1] + f.riser, f.from[1] - 0.05], [run, f.to[1], f.to[1] - RAMP_DEPTH]] as const) {
      for (const side of [-half, half]) {
        const x = f.from[0] + f.dir[0] * d + f.out[0] * side;
        const z = f.from[2] + f.dir[1] * d + f.out[1] * side;
        pts.push(x, yTop, z, x, yBot, z);
      }
    }
    shapes.push({ kind: 'hull', points: pts });
  }
  for (const b of [...l.landings, ...l.deck, ...l.cabWalls, l.doorLeaf, l.hatchBlock]) shapes.push(boxShape(b));
  // The window sills stand as walls up to the furniture block height: no climbing onto a ledge.
  for (const b of l.frame.sills) shapes.push(boxShape({ min: b.min, max: [b.max[0], Math.max(b.max[1], deckY + blocks.furniture), b.max[2]] }));
  shapes.push(boxShape(l.gate));
  // Ceiling and roof: no jumping through either, inside or out on the catwalk.
  shapes.push(boxShape(l.ceiling), boxShape(l.roof.slab));
  {
    const { half: r, base, apex } = l.roof;
    shapes.push({ kind: 'hull', points: [-r, base, -r, r, base, -r, r, base, r, -r, base, r, 0, apex, 0] });
  }
  for (const r of l.rails) {
    // Rails on the catwalk stand as tall walls (no jumping off); the stair's handrails keep their height.
    const height = Math.abs(r.a[1] - deckY) < 1e-6 && Math.abs(r.b[1] - deckY) < 1e-6 ? Math.max(r.height, catwalkBlock) : r.height;
    const d = [r.b[0] - r.a[0], r.b[2] - r.a[2]];
    const len = Math.hypot(d[0], d[1]) || 1;
    const n = [-d[1] / len, d[0] / len];
    const t = RAIL_THICKNESS / 2;
    const pts: number[] = [];
    for (const p of [r.a, r.b]) for (const s of [-t, t]) for (const y of [p[1], p[1] + height]) pts.push(p[0] + n[0] * s, y, p[2] + n[1] * s);
    shapes.push({ kind: 'hull', points: pts });
  }
  return shapes;
}
