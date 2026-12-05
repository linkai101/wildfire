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

export function buildLookoutTower(pal: LinearPalette): BufferGeometry {
  const b = new GeoBuilder();
  const baseHalf = 4.2;
  const topHalf = 2.8;
  const legH = 14;
  const wood = pal.woodLight;
  const woodDark = mixRgb(pal.woodLight, pal.woodDark, 0.5);
  const corners = (half: number, y: number) => [
    new Vector3(-half, y, -half), new Vector3(half, y, -half), new Vector3(half, y, half), new Vector3(-half, y, half),
  ];
  const addBeam = (a: Vector3, c: Vector3, w: number, color = wood) => {
    const { geo, matrix } = beam(a, c, w, w);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };

  // Footings, legs and braces.
  const bottom = corners(baseHalf, 0);
  const topC = corners(topHalf, legH);
  for (let i = 0; i < 4; i++) {
    b.add(box(1, 0.5, 1), { flat: true, color: pal.rockShade, matrix: trs(bottom[i].x, 0.15, bottom[i].z) });
    addBeam(bottom[i], topC[i], 0.32);
  }
  const levels = 4;
  for (let l = 0; l <= levels; l++) {
    const t = l / levels;
    const y = legH * t;
    const half = baseHalf + (topHalf - baseHalf) * t;
    const ring = corners(half, y);
    for (let i = 0; i < 4; i++) {
      const a = ring[i];
      const c = ring[(i + 1) % 4];
      if (l > 0) addBeam(a, c, 0.2, woodDark);
      if (l < levels) {
        const t2 = (l + 1) / levels;
        const half2 = baseHalf + (topHalf - baseHalf) * t2;
        const next = corners(half2, legH * t2);
        addBeam(a, next[(i + 1) % 4], 0.14, woodDark);
        addBeam(c, next[i], 0.14, woodDark);
      }
    }
  }

  // Zig-zag stairs inside the frame: alternating flights with landings.
  const flights = 4;
  const stairW = 1.1;
  for (let f = 0; f < flights; f++) {
    const y0 = (legH / flights) * f;
    const y1 = (legH / flights) * (f + 1);
    const dir = f % 2 === 0 ? 1 : -1;
    const x = 0.9;
    const z0 = -dir * 2.2;
    const z1 = dir * 2.2;
    const steps = 9;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      b.add(box(stairW, 0.06, 0.32), { flat: true, color: wood, matrix: trs(x, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t) });
    }
    for (const sx of [x - stairW / 2, x + stairW / 2]) addBeam(new Vector3(sx, y0, z0), new Vector3(sx, y1, z1), 0.12, woodDark);
    // Handrail on the outer side.
    addBeam(new Vector3(x + stairW / 2, y0 + 1, z0), new Vector3(x + stairW / 2, y1 + 1, z1), 0.06, wood);
    b.add(box(stairW + 0.4, 0.12, 1.2), { flat: true, color: wood, matrix: trs(x, y1, z1 + dir * 0.4) });
  }

  // Cab: deck with catwalk, walls with a band of windows, pyramid roof.
  const cabHalf = 2.3;
  const deckHalf = 3.4;
  const deckY = legH;
  b.add(box(deckHalf * 2, 0.25, deckHalf * 2), { flat: true, color: wood, matrix: trs(0, deckY, 0) });
  const rail = corners(deckHalf, deckY + 1.05);
  const railLow = corners(deckHalf, deckY + 0.12);
  for (let i = 0; i < 4; i++) {
    addBeam(rail[i], rail[(i + 1) % 4], 0.08);
    addBeam(railLow[i], rail[i], 0.1);
    // Balusters.
    for (let k = 1; k < 6; k++) {
      const p = railLow[i].clone().lerp(railLow[(i + 1) % 4], k / 6);
      addBeam(p, p.clone().setY(deckY + 1.05), 0.05);
    }
  }
  const sillY = deckY + 1.0;
  b.add(box(cabHalf * 2, 1.0, cabHalf * 2), { flat: true, color: pal.woodLight, matrix: trs(0, deckY + 0.6, 0) });
  b.add(box(cabHalf * 2 - 0.1, 1.5, cabHalf * 2 - 0.1), { flat: true, color: pal.window, matrix: trs(0, sillY + 0.85, 0) });
  for (const c of corners(cabHalf, 0)) b.add(box(0.16, 1.7, 0.16), { flat: true, color: wood, matrix: trs(c.x, sillY + 0.85, c.z) });
  // Window mullions.
  for (let i = -2; i <= 2; i++) {
    const o = (i / 2.5) * cabHalf;
    b.add(box(0.06, 1.5, 0.06), { flat: true, color: wood, matrix: trs(o, sillY + 0.85, cabHalf) });
    b.add(box(0.06, 1.5, 0.06), { flat: true, color: wood, matrix: trs(o, sillY + 0.85, -cabHalf) });
    b.add(box(0.06, 1.5, 0.06), { flat: true, color: wood, matrix: trs(cabHalf, sillY + 0.85, o) });
    b.add(box(0.06, 1.5, 0.06), { flat: true, color: wood, matrix: trs(-cabHalf, sillY + 0.85, o) });
  }
  b.add(box(cabHalf * 2 + 0.1, 0.2, cabHalf * 2 + 0.1), { flat: true, color: pal.woodLight, matrix: trs(0, sillY + 1.7, 0) });
  const roof = cone(deckHalf * 1.42, 1.6, 4);
  b.add(roof, { flat: true, color: pal.roof, matrix: trs(0, sillY + 2.6, 0, Math.PI / 4) });
  roof.dispose();
  return b.build();
}

// ---------------------------------------------------------------- town

export type TownBuildingKind = 'house' | 'shop' | 'fireStation' | 'rangerStation' | 'storefront';

/** Footprint [along street, depth] in metres; defaults keep editor thumbnails sensible. */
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
