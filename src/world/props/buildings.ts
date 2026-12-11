/**
 * Procedural buildings: a fire lookout tower (scenery set piece with stairs)
 * and the town's simple massing (houses, shops, fire and ranger stations, the
 * bridge deck). Original designs; origin at base centre, +Z front (for town
 * buildings, the side facing the street), +X along the street.
 */
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { config } from '../../config';
import { hexToLinear, type RGB } from '../../art/color';
import type { LinearPalette } from '../fields';
import { mulberry32 } from '../noise';
import { GeoBuilder, beam, box, cone, cyl, mixRgb, scaleRgb, trs } from './geomKit';
import { cabFurniture, lookoutLayout } from './lookoutLayout';
import type { PropLight } from '../PropRegistry';

export function buildLookoutTower(pal: LinearPalette): BufferGeometry {
  const c = config.buildings.lookout;
  const L = lookoutLayout(c);
  const b = new GeoBuilder();
  const wood = pal.woodLight;
  const woodDark = mixRgb(pal.woodLight, pal.woodDark, 0.5);
  const tread = mixRgb(pal.woodLight, pal.woodDark, 0.2);
  const concrete = hexToLinear(c.concrete);
  const V = (p: readonly number[]) => new Vector3(p[0], p[1], p[2]);
  const addBeam = (a: Vector3, e: Vector3, w: number, color: RGB, h = w) => {
    const { geo, matrix } = beam(a, e, w, h);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };
  const addBox = (bx: { min: number[]; max: number[] }, color: RGB) => {
    const [x0, y0, z0] = bx.min;
    const [x1, y1, z1] = bx.max;
    b.add(box(x1 - x0, y1 - y0, z1 - z0), { flat: true, color, matrix: trs((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) });
  };

  // Piers: a little wider at the foot.
  for (const p of L.piers) {
    const h = p.max[1] - p.min[1];
    const r = ((p.max[0] - p.min[0]) / 2) * Math.SQRT2;
    const g = cyl(r, r * 1.25, h, 4);
    b.add(g, { flat: true, color: concrete, matrix: trs((p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2, Math.PI / 4) });
    g.dispose();
  }
  for (const m of L.members) addBeam(V(m.a), V(m.b), m.size, m.kind === 'leg' ? wood : woodDark);

  // Flights: two stringers under open treads.
  for (const f of L.flights) {
    const run = f.going * (f.risers - 1);
    const rotY = f.dir[0] !== 0 ? Math.PI / 2 : 0;
    for (const side of [-1, 1]) {
      const o = side * (f.width / 2 + 0.04);
      const at = (d: number, y: number) => new Vector3(f.from[0] + f.dir[0] * d + f.out[0] * o, y, f.from[2] + f.dir[1] * d + f.out[1] * o);
      // The stringer's top runs just under the treads' back edges.
      addBeam(at(-0.05, f.from[1] - 0.02), at(run, f.to[1] - f.riser - 0.02), 0.07, woodDark, 0.26);
    }
    for (let i = 1; i < f.risers; i++) {
      const d = (i - 0.5) * f.going;
      b.add(box(f.width + 0.06, 0.05, f.going + 0.04), {
        flat: true, color: tread,
        matrix: trs(f.from[0] + f.dir[0] * d, f.from[1] + i * f.riser - 0.025, f.from[2] + f.dir[1] * d, rotY),
      });
    }
  }
  for (const l of L.landings) addBox(l, tread);
  for (const d of L.deck) addBox(d, wood);

  // Rails: posts, a handrail and a mid rail.
  for (const r of L.rails) {
    const a = V(r.a), e = V(r.b);
    const len = Math.hypot(e.x - a.x, e.z - a.z);
    const posts = Math.max(1, Math.ceil(len / 1.5));
    for (let i = 0; i <= posts; i++) {
      const p = a.clone().lerp(e, i / posts);
      addBeam(p, p.clone().setY(p.y + r.height), 0.07, wood);
    }
    const up = new Vector3(0, r.height, 0);
    addBeam(a.clone().add(up), e.clone().add(up), 0.08, wood);
    up.y = r.height * 0.5;
    addBeam(a.clone().add(up), e.clone().add(up), 0.05, wood);
  }

  // Cab: wall below the sills, an open band of window frames, a doorway on the front with the door swung in,
  // a ceiling, and a hipped roof over the catwalk.
  const plank = pal.woodLight;
  // The shell is laid out in lookoutLayout (cabFrame): planks below the sills and round the door, trim for the rest.
  const F = L.frame;
  for (const w of F.walls) addBox(w, plank);
  for (const x of [...F.sills, ...F.posts, ...F.heads]) addBox(x, wood);
  for (const x of F.casing) addBox(x, woodDark);
  const doorColor = hexToLinear(config.buildings.door);
  addBox(L.doorLeaf, doorColor);
  // Ceiling, then the roof (its overhang shades the catwalk).
  addBox(L.ceiling, hexToLinear(c.interior.colors.ceiling));
  // The roof: a thick eave slab (fascia round the edge, a flat soffit under the overhang), the hipped pyramid on it.
  addBox(L.roof.slab, woodDark);
  const roof = cone(L.roof.half * Math.SQRT2, L.roof.apex - L.roof.base, 4);
  b.add(roof, { flat: true, color: pal.roof, matrix: trs(0, (L.roof.base + L.roof.apex) / 2, 0, Math.PI / 4) });
  roof.dispose();
  // The foot of the stair is shut by a collider only (lookoutCollision's gate), nothing drawn.
  return b.build();
}

/** The cab's window panes (drawn with the see-through glass material; see World). */
export function buildLookoutGlass(): BufferGeometry {
  const c = config.buildings.lookout;
  const color = hexToLinear(c.glass.color);
  const b = new GeoBuilder();
  for (const g of lookoutLayout(c).frame.glass) {
    b.add(box(g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]), { flat: true, color, matrix: trs((g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2) });
  }
  return b.build();
}

/** The cab's lights in tower space: the desk lamp, when it is on. */
export function lookoutLights(): PropLight[] {
  const l = config.buildings.lookout.interior.lamp;
  if (!l.on) return [];
  return [{ pos: [l.at[0], config.buildings.lookout.deckHeight + l.y, l.at[1]], color: l.color, intensity: l.intensity, radius: l.radius, bulb: l.bulb, halo: l.halo }];
}

/**
 * The lookout cab's own fittings (prop type lookoutInterior, origin at the
 * tower's base like the tower, so it is placed with the same position and
 * rotation): a fire finder on its stand and a rug.
 * The rest of the furniture is office-pack models placed as `model` props.
 */
export function buildLookoutInterior(pal: LinearPalette): BufferGeometry {
  const c = config.buildings.lookout;
  const col = c.interior.colors;
  const brass = hexToLinear(col.brass);
  const woodDark = mixRgb(pal.woodLight, pal.woodDark, 0.6);
  const b = new GeoBuilder();
  const at = (w: number, h: number, d: number, x: number, y: number, z: number, color: RGB) =>
    b.add(box(w, h, d), { flat: true, color, matrix: trs(x, y, z) });
  for (const { kind, box: bx } of cabFurniture(c)) {
    const [x0, y0, z0] = bx.min;
    const [x1, y1, z1] = bx.max;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, h = y1 - y0, d = z1 - z0;
    switch (kind) {
      case 'firefinder': {
        buildFireFinder(b, { cx, cz, y0, h, r: w / 2 }, { wood: woodDark, woodDark: mixRgb(pal.woodDark, woodDark, 0.35), brass, paper: hexToLinear(col.paper), ink: hexToLinear(col.mapInk) });
        break;
      }
      case 'rug': {
        at(w, h, d, cx, y0 + h / 2, cz, hexToLinear(col.rug));
        at(w - 0.2, h + 0.002, d - 0.2, cx, y0 + h / 2 + 0.001, cz, mixRgb(hexToLinear(col.rug), hexToLinear(col.paper), 0.25));
        at(w - 0.4, h + 0.004, d - 0.4, cx, y0 + h / 2 + 0.002, cz, hexToLinear(col.rug));
        break;
      }
    }
  }
  return b.build();
}

/**
 * An Osborne-style fire finder (an original model of the general instrument):
 * a square wooden stand with an apron and a low shelf, and on it a round map
 * table: a paper map with range rings and cross lines, a brass azimuth
 * ring ticked every 10 degrees, and the sights at opposite ends of a diameter
 * (a front frame with cross hairs, a rear peep plate) with two handles. Fits
 * inside the cylinder of radius `r`, height `h`, its foot at `y0`.
 */
function buildFireFinder(
  b: GeoBuilder,
  { cx, cz, y0, h, r }: { cx: number; cz: number; y0: number; h: number; r: number },
  k: { wood: RGB; woodDark: RGB; brass: RGB; paper: RGB; ink: RGB },
): void {
  const put = (w: number, hh: number, d: number, x: number, y: number, z: number, color: RGB, rotY = 0) =>
    b.add(box(w, hh, d), { flat: true, color, matrix: trs(cx + x, y, cz + z, rotY) });
  const disc = (rad: number, hh: number, y: number, color: RGB, seg = 32, sx = 1, sz = 1, x = 0, z = 0, rotY = 0) => {
    const g = cyl(rad, rad, hh, seg);
    b.add(g, { flat: true, color, matrix: trs(cx + x, y, cz + z, rotY, sx, 1, sz) });
    g.dispose();
  };
  /** A flat ring of `seg` short boxes, each `width` across and `hh` tall, centred on radius `rad`. */
  const ring = (rad: number, width: number, hh: number, y: number, color: RGB, seg = 48) => {
    const len = ((2 * Math.PI * rad) / seg) * 1.04;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      put(len, hh, width, rad * Math.sin(a), y, rad * Math.cos(a), color, a);
    }
  };

  // Stand: square, its corners inside the collider's circle.
  const s = r * 0.68, leg = 0.06, topT = 0.04;
  const standTop = y0 + h * 0.83;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) put(leg, standTop - topT - y0, leg, sx * (s - leg / 2 - 0.02), (y0 + standTop - topT) / 2, sz * (s - leg / 2 - 0.02), k.woodDark);
  for (const [ax, az] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    const span = 2 * (s - 0.03);
    put(az ? span : 0.025, 0.11, az ? 0.025 : span, ax * (s - 0.035), standTop - topT - 0.055, az * (s - 0.035), k.woodDark);
  }
  put(2 * s - 0.1, 0.025, 2 * s - 0.1, 0, y0 + 0.2, 0, k.woodDark);
  put(2 * s, topT, 2 * s, 0, standTop - topT / 2, 0, k.wood);

  // The map table: a wooden base plate, the paper map, its markings.
  const plate = 0.035, base = standTop + plate;
  disc(r, plate, standTop + plate / 2, k.woodDark);
  const mapR = r - 0.055;
  disc(mapR, 0.006, base + 0.003, k.paper);
  const ink = base + 0.0065;
  for (const rr of [mapR * 0.33, mapR * 0.66]) ring(rr, 0.006, 0.002, ink, k.ink, 40);
  disc(0.012, 0.004, ink + 0.001, k.ink, 8);

  // Azimuth ring: brass. Its ticks, the map's cross lines and its north are laid to the world's north
  // (buildFireFinderDial), and the sights turn (buildFireFinderSights): src/lookout/FireFinder.ts draws both.
  ring(r - 0.027, 0.05, 0.018, base + 0.009, k.brass, 56);
}

/** The fire finder's size and colours, as the cab lays it out (its cylinder: centre, foot, height, radius). */
function fireFinderDims(): { cx: number; cz: number; y0: number; h: number; r: number; k: { brass: RGB; ink: RGB } } {
  const c = config.buildings.lookout;
  const f = cabFurniture(c).find((q) => q.kind === 'firefinder')!.box;
  const col = c.interior.colors;
  return {
    cx: (f.min[0] + f.max[0]) / 2,
    cz: (f.min[2] + f.max[2]) / 2,
    y0: f.min[1],
    h: f.max[1] - f.min[1],
    r: (f.max[0] - f.min[0]) / 2,
    k: { brass: hexToLinear(col.brass), ink: hexToLinear(col.mapInk) },
  };
}

/** Heights on the fire finder (above its foot): the map table's top, the azimuth ring's top, the sights' top. */
function fireFinderHeights(h: number): { base: number; ringTop: number; top: number } {
  const standTop = h * 0.83, plate = 0.035;
  const base = standTop + plate;
  return { base, ringTop: base + 0.018, top: h };
}

/**
 * The fire finder's sights (the alidade), which turn on the map table: a front sight (two posts, a top bar, a
 * vertical hair and a cross wire) and a rear sight (a narrow plate with a dark peep) at opposite ends of a
 * diameter, and two handles between them. Origin at the table's centre on the floor; the front sight toward -Z
 * (a bearing of 0, turned by the bearing about Y). `peep` is the peep's height and distance from the centre.
 */
export function buildFireFinderSights(): { geometry: BufferGeometry; peep: { y: number; r: number } } {
  const { y0, h, r, k } = fireFinderDims();
  const { ringTop, top: topRel } = fireFinderHeights(h);
  const b = new GeoBuilder();
  const cx = 0, cz = 0;
  const put = (w: number, hh: number, d: number, x: number, y: number, z: number, color: RGB, rotY = 0) =>
    b.add(box(w, hh, d), { flat: true, color, matrix: trs(cx + x, y, cz + z, rotY) });
  const sightR = r - 0.027, top = y0 + topRel, ring = y0 + ringTop;
  const bearing = Math.PI;
  const along = (rad: number, a: number) => [rad * Math.sin(a), rad * Math.cos(a)] as const;
  {
    const [fx, fz] = along(sightR, bearing);
    const tall = top - ring, wide = 0.09;
    const tx = Math.cos(bearing), tz = -Math.sin(bearing);
    for (const sd of [-1, 1]) put(0.012, tall, 0.012, fx + tx * sd * wide / 2, ring + tall / 2, fz + tz * sd * wide / 2, k.brass, bearing);
    put(wide + 0.012, 0.012, 0.012, fx, top - 0.006, fz, k.brass, bearing);
    put(0.003, tall - 0.012, 0.003, fx, ring + (tall - 0.012) / 2, fz, k.ink, bearing);
    put(wide, 0.003, 0.003, fx, ring + tall * 0.55, fz, k.ink, bearing);
    put(wide + 0.03, 0.012, 0.03, fx, ring + 0.006, fz, k.brass, bearing);
  }
  const peepTall = (top - ring) * 0.8;
  {
    const [px, pz] = along(sightR, bearing + Math.PI);
    put(0.045, peepTall, 0.006, px, ring + peepTall / 2, pz, k.brass, bearing);
    put(0.012, 0.012, 0.008, px, ring + peepTall * 0.7, pz, k.ink, bearing);
    put(0.06, 0.012, 0.03, px, ring + 0.006, pz, k.brass, bearing);
  }
  // A thin bar along the diameter, joining the sights (the alidade's arm); the handles on the ring at either side.
  put(0.018, 0.006, 2 * sightR, 0, ring + 0.003, 0, k.brass);
  for (const sd of [-1, 1]) {
    const knob = cyl(0.012, 0.014, 0.045, 8);
    b.add(knob, { color: k.brass, matrix: trs(sd * sightR, ring + 0.0225, 0) });
    knob.dispose();
  }
  return { geometry: b.build(), peep: { y: ring + peepTall * 0.7, r: sightR } };
}

/**
 * The fire finder's dial, laid to the world's north (-Z), whichever way the tower turns: the azimuth ring's ticks
 * every 10 degrees (longer at the four quarters), the map's cross lines, a dark wedge on the paper toward north and
 * a brass pin over the ring's north tick. Origin at the table's centre on the floor.
 */
export function buildFireFinderDial(): BufferGeometry {
  const { y0, h, r, k } = fireFinderDims();
  const { base, ringTop } = fireFinderHeights(h);
  const m = config.fireFinder.northMark;
  const b = new GeoBuilder();
  const mapR = r - 0.055;
  const put = (w: number, hh: number, d: number, x: number, y: number, z: number, color: RGB, rotY = 0) =>
    b.add(box(w, hh, d), { flat: true, color, matrix: trs(x, y, z, rotY) });
  const ink = y0 + base + 0.0065;
  put(0.005, 0.002, 2 * mapR, 0, ink, 0, k.ink);
  put(2 * mapR, 0.002, 0.005, 0, ink, 0, k.ink);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, long = i % 9 === 0;
    const rr = r - (long ? 0.03 : 0.018);
    put(0.004, 0.003, long ? 0.04 : 0.018, rr * Math.sin(a), y0 + base + 0.0195, rr * Math.cos(a), k.ink, a);
  }
  // A slim wedge (a box tapering is enough at this size: two boxes, narrower toward the tip).
  b.add(box(m.width, 0.002, m.length), { flat: true, color: k.ink, matrix: trs(0, y0 + base + 0.008, -mapR + m.length / 2 + 0.01) });
  b.add(box(m.width * 0.45, 0.0025, m.length * 0.5), { flat: true, color: k.ink, matrix: trs(0, y0 + base + 0.0085, -mapR + 0.01 + m.length * 0.25) });
  b.add(box(0.016, 0.02, 0.016), { flat: true, color: k.brass, matrix: trs(0, y0 + ringTop + 0.01, -(r - 0.027)) });
  return b.build();
}

// ---------------------------------------------------------------- town

export type TownBuildingKind = 'house' | 'shop' | 'fireStation' | 'rangerStation' | 'storefront';

/** Footprint [along street, depth] in metres; the defaults when a prop gives none. */
const DEFAULT_FOOTPRINT: Record<TownBuildingKind, [number, number]> = {
  house: [10, 8],
  shop: [16, 11],
  fireStation: [20, 13],
  rangerStation: [18, 11],
  storefront: [9, 15],
};

export function footprintOf(kind: TownBuildingKind, params: Record<string, unknown>): [number, number] {
  const f = params.footprint;
  if (Array.isArray(f) && f.length === 2 && f.every((v) => typeof v === 'number' && v > 0)) return [f[0], f[1]];
  return DEFAULT_FOOTPRINT[kind];
}

/** Wall height of a building (also used for its collider). */
export function wallHeightOf(kind: TownBuildingKind, params: Record<string, unknown>): number {
  const c = config.buildings;
  if (kind === 'house') return c.storeyHeight * (rng(params)() < c.twoStoreyShare ? 2 : 1);
  if (kind === 'storefront') return c.storefront.groundFloor + (storeysOf(params) - 1) * c.storefront.upperFloor;
  return c.storeyHeight * c[kind].storeys;
}

const rng = (params: Record<string, unknown>) => mulberry32(Number(params.variant ?? 0) * 7919 + 17);
const pick = <T>(arr: readonly T[], r: () => number): T => arr[Math.floor(r() * arr.length) % arr.length];

/**
 * Gable roof over a w x d box: ridge along X at height h above the eaves.
 * Returns the two slopes and the two gable-end triangles separately so the
 * ends can take the wall colour.
 */
function gable(w: number, d: number, h: number): { slopes: BufferGeometry; ends: BufferGeometry } {
  const x = w / 2;
  const z = d / 2;
  const A = [-x, 0, z], B = [x, 0, z], C = [x, 0, -z], D = [-x, 0, -z], R1 = [-x, h, 0], R2 = [x, h, 0];
  const tris = (...t: number[][]) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(t.flat()), 3));
    return g;
  };
  return {
    slopes: tris(A, B, R2, A, R2, R1, C, D, R1, C, R1, R2),
    ends: tris(D, A, R1, B, C, R2),
  };
}

/** Box walls on a plinth with a gable roof: the shared body of houses and the stations. `oz` shifts it along Z. */
function gabledBody(b: GeoBuilder, w: number, d: number, wallH: number, wall: RGB, roof: RGB, trim: RGB, oz = 0): void {
  const c = config.buildings;
  const plinthH = c.plinthDepth + c.plinthHeight;
  b.add(box(w + 0.2, plinthH, d + 0.2), { flat: true, color: trim, matrix: trs(0, c.plinthHeight - plinthH / 2, oz) });
  b.add(box(w, wallH, d), { flat: true, color: wall, matrix: trs(0, c.plinthHeight + wallH / 2, oz) });
  const eave = c.plinthHeight + wallH;
  const rise = d * c.roofPitch;
  const o = c.overhang;
  const drop = o * c.roofPitch * 2;
  const outer = gable(w + o * 2, d + o * 2, rise + drop);
  b.add(outer.slopes, { flat: true, color: roof, matrix: trs(0, eave - drop, oz) });
  // Undersides, so the overhang reads from below.
  const under = outer.slopes.clone();
  const idx = under.getAttribute('position').array as Float32Array;
  for (let i = 0; i < idx.length; i += 9) for (let k = 0; k < 3; k++) [idx[i + 3 + k], idx[i + 6 + k]] = [idx[i + 6 + k], idx[i + 3 + k]];
  b.add(under, { flat: true, color: scaleRgb(roof, 0.6), matrix: trs(0, eave - drop - 0.02, oz) });
  under.dispose();
  outer.slopes.dispose();
  outer.ends.dispose();
  const inner = gable(w, d, rise).ends;
  b.add(inner, { flat: true, color: wall, matrix: trs(0, eave, oz) });
  inner.dispose();
  // Fascia along the eaves.
  for (const sz of [-1, 1]) b.add(box(w + o * 2, 0.18, 0.12), { flat: true, color: trim, matrix: trs(0, eave - drop, oz + sz * (d / 2 + o)) });
}

/** Door and a row of windows per storey on the front (+Z) face of a body `d` deep, shifted `oz` along Z. */
function frontage(b: GeoBuilder, pal: LinearPalette, w: number, d: number, storeys: number, oz = 0): void {
  const c = config.buildings;
  const door = hexToLinear(c.door);
  const trim = hexToLinear(c.trim);
  const z = oz + d / 2 + 0.03;
  const base = c.plinthHeight;
  b.add(box(1.1, 2.1, 0.08), { flat: true, color: door, matrix: trs(0, base + 1.05, z) });
  const n = Math.max(1, Math.floor((w - 2) / 3));
  for (let s = 0; s < storeys; s++) {
    const y = base + s * c.storeyHeight + 1.6;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) * ((w - 2) / n);
      if (s === 0 && Math.abs(x) < 1.2) continue;
      b.add(box(1.25, 1.15, 0.1), { flat: true, color: trim, matrix: trs(x, y, z) });
      b.add(box(1.0, 0.9, 0.12), { flat: true, color: pal.window, matrix: trs(x, y, z) });
    }
  }
}

export function buildHouse(pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings;
  const r = rng(params);
  const [w, d] = footprintOf('house', params);
  const wallH = wallHeightOf('house', params);
  const wall = hexToLinear(pick(c.siding, r));
  const roof = hexToLinear(pick(c.roofs, r));
  const b = new GeoBuilder();
  gabledBody(b, w, d, wallH, wall, roof, hexToLinear(c.trim));
  frontage(b, pal, w, d, Math.round(wallH / c.storeyHeight));
  return b.build();
}

export function buildShop(pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings;
  const s = c.shop;
  const r = rng(params);
  const [w, d] = footprintOf('shop', params);
  const wallH = c.storeyHeight * s.storeys;
  const wall = hexToLinear(pick(c.siding, r));
  const trim = hexToLinear(c.trim);
  const b = new GeoBuilder();
  const plinthH = c.plinthDepth + c.plinthHeight;
  b.add(box(w + 0.2, plinthH, d + 0.2), { flat: true, color: trim, matrix: trs(0, c.plinthHeight - plinthH / 2, 0) });
  b.add(box(w, wallH, d), { flat: true, color: wall, matrix: trs(0, c.plinthHeight + wallH / 2, 0) });
  // Flat roof behind a false front.
  const top = c.plinthHeight + wallH;
  b.add(box(w + 0.2, 0.2, d + 0.2), { flat: true, color: scaleRgb(wall, 0.7), matrix: trs(0, top, 0) });
  b.add(box(w, s.parapet, 0.3), { flat: true, color: wall, matrix: trs(0, top + s.parapet / 2, d / 2 - 0.15) });
  b.add(box(w + 0.3, 0.2, 0.4), { flat: true, color: trim, matrix: trs(0, top + s.parapet, d / 2 - 0.15) });
  // Shop windows either side of the door.
  const z = d / 2 + 0.03;
  for (const sx of [-1, 1]) b.add(box(w * 0.32, 1.9, 0.1), { flat: true, color: pal.window, matrix: trs(sx * w * 0.25, c.plinthHeight + 1.4, z) });
  b.add(box(1.4, 2.3, 0.08), { flat: true, color: hexToLinear(c.door), matrix: trs(0, c.plinthHeight + 1.15, z) });
  // Striped awning, sloping down toward the street.
  const awA = hexToLinear(s.awningA);
  const awB = hexToLinear(s.awningB);
  const n = s.awningStripes;
  const aw = w * 0.9;
  const y0 = c.plinthHeight + 2.9;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5 - n / 2) * (aw / n);
    const { geo, matrix } = beam(new Vector3(x, y0, d / 2), new Vector3(x, y0 - 0.6, d / 2 + s.awningDepth), aw / n, 0.08);
    b.add(geo, { flat: true, color: i % 2 ? awB : awA, matrix });
    geo.dispose();
  }
  return b.build();
}

export function buildFireStation(_pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings;
  const f = c.fireStation;
  const [w, d] = footprintOf('fireStation', params);
  const wallH = c.storeyHeight * f.storeys;
  const wall = hexToLinear(f.wall);
  const trim = hexToLinear(c.trim);
  const b = new GeoBuilder();
  gabledBody(b, w, d, wallH, wall, hexToLinear(c.roofs[0]), trim);
  // Engine bays across most of the front, a side door, and a hose tower at the back corner.
  const z = d / 2 + 0.03;
  const bayW = Math.min(3.8, (w * 0.7) / f.bays - 0.6);
  for (let i = 0; i < f.bays; i++) {
    const x = (i + 0.5 - f.bays / 2) * (w * 0.7 / f.bays) - w * 0.1;
    b.add(box(bayW + 0.3, f.bayHeight + 0.2, 0.1), { flat: true, color: trim, matrix: trs(x, c.plinthHeight + (f.bayHeight + 0.2) / 2, z) });
    b.add(box(bayW, f.bayHeight, 0.14), { flat: true, color: hexToLinear(f.bayDoor), matrix: trs(x, c.plinthHeight + f.bayHeight / 2, z) });
  }
  b.add(box(1.1, 2.1, 0.08), { flat: true, color: hexToLinear(c.door), matrix: trs(w * 0.4, c.plinthHeight + 1.05, z) });
  const towerH = wallH + d * c.roofPitch + 4;
  b.add(box(3, towerH, 3), { flat: true, color: wall, matrix: trs(w / 2 - 1.5, c.plinthHeight + towerH / 2, -d / 2 + 1.5) });
  const cap = cone(2.6, 1.4, 4);
  b.add(cap, { flat: true, color: hexToLinear(c.roofs[0]), matrix: trs(w / 2 - 1.5, c.plinthHeight + towerH + 0.7, -d / 2 + 1.5, Math.PI / 4) });
  cap.dispose();
  return b.build();
}

export function buildRangerStation(pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings;
  const rs = c.rangerStation;
  const [w, d] = footprintOf('rangerStation', params);
  const wallH = c.storeyHeight * rs.storeys;
  const wall = hexToLinear(rs.wall);
  const trim = hexToLinear(c.trim);
  const b = new GeoBuilder();
  // The body sits back so a covered porch runs along the front within the footprint.
  const bodyD = d - rs.porchDepth;
  const oz = -rs.porchDepth / 2;
  gabledBody(b, w, bodyD, wallH, wall, hexToLinear(rs.roof), trim, oz);
  frontage(b, pal, w, bodyD, 1, oz);
  // Porch deck, posts and a lean-to roof.
  const front = d / 2 - rs.porchDepth;
  b.add(box(w, 0.25, rs.porchDepth), { flat: true, color: pal.woodLight, matrix: trs(0, c.plinthHeight, d / 2 - rs.porchDepth / 2) });
  for (let i = 0; i <= 4; i++) b.add(box(0.2, 2.6, 0.2), { flat: true, color: pal.woodLight, matrix: trs((i / 4 - 0.5) * (w - 0.4), c.plinthHeight + 1.3, d / 2 - 0.2) });
  const { geo, matrix } = beam(new Vector3(0, c.plinthHeight + wallH, front), new Vector3(0, c.plinthHeight + 2.7, d / 2 + 0.3), w + 0.4, 0.15);
  b.add(geo, { flat: true, color: hexToLinear(rs.roof), matrix });
  geo.dispose();
  return b.build();
}

/** A plank deck with railings, level with the road it carries (length along local Z). */
export function buildBridge(pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings.bridge;
  const len = Number(params.length ?? 14);
  const wid = Number(params.width ?? 8);
  const b = new GeoBuilder();
  const dark = mixRgb(pal.woodLight, pal.woodDark, 0.5);
  b.add(box(wid, c.deckThickness, len), { flat: true, color: pal.woodDark, matrix: trs(0, -c.deckThickness / 2 + 0.05, 0) });
  const posts = Math.max(2, Math.round(len / c.postSpacing) + 1);
  for (const sx of [-1, 1]) {
    const x = sx * (wid / 2 - 0.15);
    for (let i = 0; i < posts; i++) {
      const z = (i / (posts - 1) - 0.5) * len;
      b.add(box(0.22, c.railHeight, 0.22), { flat: true, color: dark, matrix: trs(x, c.railHeight / 2, z) });
    }
    b.add(box(0.14, 0.16, len), { flat: true, color: pal.woodLight, matrix: trs(x, c.railHeight, 0) });
    b.add(box(0.1, 0.1, len), { flat: true, color: pal.woodLight, matrix: trs(x, c.railHeight * 0.5, 0) });
  }
  return b.build();
}

// ---------------------------------------------------------------- downtown

/** Storeys of a storefront (1-3, default 2). */
export function storeysOf(params: Record<string, unknown>): number {
  return Math.max(1, Math.min(3, Math.round(Number(params.storeys ?? 2))));
}

export type StorefrontStyle = 'brick' | 'clapboard' | 'balcony';

/**
 * A downtown row building: flat roof behind a cornice (brick) or a false
 * front (clapboard), a shopfront with a sign band, tall upper windows, and the
 * sidewalk with its kerb in front of it (so a row of them makes a continuous
 * sidewalk). `balcony` adds a covered upper veranda over the sidewalk on posts.
 * Front faces +Z; the sidewalk runs from the front wall to z = d/2 + sidewalkDepth.
 */
export function buildStorefront(pal: LinearPalette, params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings;
  const s = c.storefront;
  const r = rng(params);
  const [w, d] = footprintOf('storefront', params);
  const storeys = storeysOf(params);
  const style = (params.style ?? 'clapboard') as StorefrontStyle;
  const brick = style === 'brick';
  const H = wallHeightOf('storefront', params);
  const base = s.sidewalkHeight;
  const top = base + H;
  const wall = hexToLinear(pick(brick ? s.brick : s.painted, r));
  const trim = hexToLinear(s.trim);
  const dark = hexToLinear(s.trimDark);
  const z = d / 2 + 0.03;
  const b = new GeoBuilder();
  const add = (g: BufferGeometry, color: RGB, x: number, y: number, zz: number) => b.add(g, { flat: true, color, matrix: trs(x, y, zz) });

  // Foundation, body and flat roof.
  const footH = c.plinthDepth + base;
  add(box(w, footH, d), scaleRgb(wall, 0.6), 0, base - footH / 2, 0);
  add(box(w, H, d), wall, 0, base + H / 2, 0);
  add(box(w - 0.3, 0.12, d - 0.3), scaleRgb(wall, 0.55), 0, top + 0.06, 0);
  if (brick) {
    // Cornice, parapet with a raised centre, and pilasters at the party walls.
    add(box(w + 0.1, 0.4, 0.5), trim, 0, top - 0.25, d / 2 + 0.15);
    add(box(w, s.parapet, 0.35), wall, 0, top + s.parapet / 2, d / 2 - 0.17);
    add(box(w * 0.4, 0.5, 0.35), wall, 0, top + s.parapet + 0.25, d / 2 - 0.17);
    add(box(w * 0.4 + 0.2, 0.15, 0.45), trim, 0, top + s.parapet + 0.55, d / 2 - 0.17);
    for (const sx of [-1, 1]) add(box(0.45, H, 0.16), scaleRgb(wall, 0.85), sx * (w / 2 - 0.22), base + H / 2, z);
  } else {
    // Wooden false front with a cap.
    add(box(w, s.falseFront, 0.25), wall, 0, top + s.falseFront / 2, d / 2 - 0.12);
    add(box(w + 0.3, 0.18, 0.45), trim, 0, top + s.falseFront, d / 2 - 0.12);
    for (const sx of [-1, 1]) add(box(0.2, H + s.falseFront, 0.12), trim, sx * (w / 2 - 0.1), base + (H + s.falseFront) / 2, z);
  }

  // Shopfront: kick plate, two big windows, door, sign band.
  add(box(w - 0.8, 0.5, 0.1), dark, 0, base + 0.25, z);
  for (const sx of [-1, 1]) {
    add(box(w * 0.36, 2.4, 0.1), trim, sx * w * 0.25, base + 1.75, z);
    add(box(w * 0.36 - 0.2, 2.2, 0.12), pal.window, sx * w * 0.25, base + 1.75, z);
  }
  add(box(1.3, 2.8, 0.1), trim, 0, base + 1.4, z);
  add(box(1.1, 2.65, 0.12), hexToLinear(c.door), 0, base + 1.33, z);
  add(box(w - 0.6, 0.75, 0.16), hexToLinear(pick(s.signs, r)), 0, base + 3.4, z);
  add(box(w - 0.4, 0.1, 0.2), trim, 0, base + 3.82, z);

  // Upper floors: tall windows with sills and lintels.
  for (let f = 1; f < storeys; f++) {
    const y = base + s.groundFloor + (f - 1) * s.upperFloor + 1.55;
    const n = Math.max(2, Math.floor(w / 2.4));
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) * ((w - 1.2) / n);
      add(box(1.05, 1.95, 0.1), trim, x, y, z);
      add(box(0.8, 1.7, 0.12), pal.window, x, y, z);
      add(box(1.25, brick ? 0.28 : 0.12, 0.16), brick ? trim : scaleRgb(trim, 0.9), x, y + 1.05, z);
    }
  }

  // Upper veranda over the sidewalk, or a striped awning over the shop windows.
  const sw = s.sidewalkDepth;
  if (style === 'balcony' && storeys >= 2) {
    const y2 = base + s.groundFloor;
    const bd = sw - 0.35;
    const roofY = Math.min(top, y2 + 3.0);
    const zf = d / 2 + bd - 0.12;
    add(box(w, 0.2, bd), pal.woodLight, 0, y2, d / 2 + bd / 2);
    const posts = Math.max(2, Math.round(w / 3) + 1);
    for (let i = 0; i < posts; i++) add(box(0.16, roofY - base, 0.16), trim, (i / (posts - 1) - 0.5) * (w - 0.3), (base + roofY) / 2, zf);
    add(box(w, 0.09, 0.09), trim, 0, y2 + 1.0, zf);
    add(box(w, 0.07, 0.07), trim, 0, y2 + 0.2, zf);
    const pickets = Math.floor(w / 0.45);
    for (let i = 0; i < pickets; i++) add(box(0.05, 0.8, 0.05), trim, (i / (pickets - 1) - 0.5) * (w - 0.3), y2 + 0.6, zf);
    add(box(w, 0.14, bd + 0.3), hexToLinear(c.roofs[0]), 0, roofY, d / 2 + bd / 2 + 0.1);
  } else if (r() < s.awningChance) {
    const a = hexToLinear(pick(s.awnings, r));
    const n = Math.max(3, Math.round(w / 0.9));
    const aw = w - 0.6;
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) * (aw / n);
      const { geo, matrix } = beam(new Vector3(x, base + 3.0, d / 2), new Vector3(x, base + 2.45, d / 2 + 1.7), aw / n, 0.06);
      b.add(geo, { flat: true, color: i % 2 ? trim : a, matrix });
      geo.dispose();
    }
  }

  // Sidewalk and kerb (deep enough to bury into sloping ground).
  const slabH = base + 0.6;
  add(box(w, slabH, sw), hexToLinear(s.sidewalk), 0, base - slabH / 2, d / 2 + sw / 2);
  add(box(w, slabH + 0.02, 0.2), hexToLinear(s.kerb), 0, base + 0.01 - slabH / 2, d / 2 + sw - 0.1);
  return b.build();
}

/** A cast-iron street lamp with a lantern. */
export function buildStreetLamp(_pal: LinearPalette): BufferGeometry {
  const l = config.buildings.streetLamp;
  const post = hexToLinear(l.post);
  const b = new GeoBuilder();
  b.add(cyl(0.16, 0.2, 0.5, 6), { flat: true, color: post, matrix: trs(0, 0.25, 0) });
  b.add(cyl(0.06, 0.08, l.height, 6), { flat: true, color: post, matrix: trs(0, l.height / 2, 0) });
  b.add(box(0.36, 0.5, 0.36), { flat: true, color: hexToLinear(l.glass), matrix: trs(0, l.height + 0.25, 0) });
  const cap = cone(0.34, 0.3, 4);
  b.add(cap, { flat: true, color: post, matrix: trs(0, l.height + 0.65, 0, Math.PI / 4) });
  cap.dispose();
  return b.build();
}
