/**
 * The fire station's training ground (prop types in PropRegistry): a drill
 * tower, the portable tank the engine drafts from, traffic cones, drums,
 * pallets, a hose drying rack, a flagpole, post-and-rail fence runs, a
 * storage container, a plywood burn prop and the station's sign. Low-poly and
 * flat-coloured, original designs. Origin at the base centre, +Z the front.
 * Sizes and colours in config.buildings.training.
 */
import type { BufferGeometry } from 'three';
import { Vector3 } from 'three';
import { config } from '../../config';
import { hexToLinear, type RGB } from '../../art/color';
import type { LinearPalette } from '../fields';
import { GeoBuilder, beam, box, cone, cyl, scaleRgb, trs } from './geomKit';

const T = () => config.buildings.training;
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);

function kit(b: GeoBuilder) {
  const at = (w: number, h: number, d: number, x: number, y: number, z: number, color: RGB, rotY = 0) => {
    const g = box(w, h, d);
    b.add(g, { flat: true, color, matrix: trs(x, y, z, rotY) });
    g.dispose();
  };
  const bar = (a: Vector3, c: Vector3, w: number, h: number, color: RGB) => {
    const { geo, matrix } = beam(a, c, w, h);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };
  const drum = (r: number, h: number, x: number, y: number, z: number, color: RGB, seg = 10) => {
    const g = cyl(r, r, h, seg);
    b.add(g, { flat: true, color, matrix: trs(x, y, z) });
    g.dispose();
  };
  return { at, bar, drum };
}

// ---------------------------------------------------------------- drill tower

export function drillTowerSize(params: Record<string, unknown>) {
  const c = T().drillTower;
  const f = params.footprint;
  const [w, d] = Array.isArray(f) && f.length === 2 ? [num(f[0], c.footprint[0]), num(f[1], c.footprint[1])] : c.footprint;
  const storeys = Math.round(num(params.storeys, c.storeys));
  return { w, d, storeys, height: storeys * c.storey, stair: c.stairWidth };
}

/**
 * A concrete drill tower: four storeys with open window and door openings for
 * ladder and hose drills, a parapet, a red standpipe up the front corner with
 * an outlet at every floor, and a steel stair tower up its east side.
 */
export function buildDrillTower(_pal: LinearPalette, params: Record<string, unknown> = {}): BufferGeometry {
  const c = T().drillTower;
  const s = drillTowerSize(params);
  const con = hexToLinear(c.concrete), dark = hexToLinear(c.concreteDark), stain = hexToLinear(c.stain), hole = hexToLinear(c.opening);
  const steel = hexToLinear(c.steel), pipe = hexToLinear(c.pipe), shutter = hexToLinear(c.shutter);
  const b = new GeoBuilder();
  const { at, bar, drum } = kit(b);
  const { w, d, storeys, height: H } = s;
  at(w + 0.3, 1.0, d + 0.3, 0, -0.35, 0, dark);
  at(w, H, d, 0, H / 2, 0, con);
  // Floor lines between the storeys.
  for (let f = 1; f <= storeys; f++) at(w + 0.08, 0.18, d + 0.08, 0, f * c.storey, 0, dark);
  /** An opening in a face (n: its outward normal along x or z), with weather streaks running down from its sill. */
  const opening = (u: number, y: number, ow: number, oh: number, n: [number, number], streak: number, shut = false) => {
    const [nx, nz] = n;
    const fx = nx ? nx * (w / 2 + 0.01) : u, fz = nz ? nz * (d / 2 + 0.01) : u;
    const put = (a: number, h: number, depth: number, yy: number, color: RGB, off = 0) => (nx ? at(depth, h, a, fx + nx * off, yy, fz, color) : at(a, h, depth, fx, yy, fz + nz * off, color));
    put(ow, oh, 0.1, y, hole);
    put(ow + 0.2, 0.12, 0.3, y - oh / 2 - 0.06, dark, 0.1);
    if (streak > 0) put(ow * 0.5, streak, 0.04, y - oh / 2 - 0.12 - streak / 2, stain, 0.02);
    // A steel shutter, swung open flat against the wall beside the opening.
    if (shut) {
      if (nx) at(0.06, oh, ow * 0.9, fx + nx * 0.05, y, fz + ow * 0.95, shutter);
      else at(ow * 0.9, oh, 0.06, fx + ow * 0.95, y, fz + nz * 0.05, shutter);
    }
  };
  for (let f = 0; f < storeys; f++) {
    const y = f * c.storey;
    // Front (+Z): a door at the foot, big openings above for ladder drills; two windows a floor on the back and west.
    if (f === 0) opening(-w / 4, 1.1, 1.2, 2.2, [0, 1], 0);
    else opening(-w / 4, y + 1.6, 1.4, 1.5, [0, 1], 0.9 + (f % 2) * 0.6, f === 2);
    opening(w / 4, y + 1.6, 1.1, 1.2, [0, 1], f === 1 ? 1.4 : 0.5);
    for (const z of [-d / 4, d / 4]) opening(z, y + 1.6, 1.1, 1.2, [-1, 0], z > 0 ? 0.8 : 0.3, f === 1 && z < 0);
    for (const x of [-w / 4, w / 4]) opening(x, y + 1.6, 1.1, 1.2, [0, -1], 0.5);
  }
  // Soot over the front openings where training fires vented (the burn room is on the first two floors).
  at(1.6, 1.2, 0.04, w / 4, 2.9, d / 2 + 0.03, scaleRgb(stain, 0.6));
  at(1.0, 0.8, 0.04, w / 4, 3.6, d / 2 + 0.035, scaleRgb(stain, 0.45));
  at(1.8, 1.0, 0.04, -w / 4, c.storey + 2.75, d / 2 + 0.03, scaleRgb(stain, 0.7));
  // Parapet, and the stair's penthouse on the roof at the back east corner.
  const p = c.parapet;
  for (const sz of [-1, 1]) at(w, p, 0.25, 0, H + p / 2, sz * (d / 2 - 0.125), con);
  for (const sx of [-1, 1]) at(0.25, p, d, sx * (w / 2 - 0.125), H + p / 2, 0, con);
  at(w + 0.12, 0.12, d + 0.12, 0, H + p, 0, dark);
  const [pw, phh] = c.penthouse;
  at(pw, phh, pw, w / 2 - pw / 2, H + phh / 2, -d / 2 + pw / 2, con);
  at(pw + 0.15, 0.15, pw + 0.15, w / 2 - pw / 2, H + phh, -d / 2 + pw / 2, dark);
  at(0.9, 2.0, 0.08, w / 2 - pw / 2, H + 1.0, -d / 2 + pw + 0.01, shutter);
  // The standpipe up the front west corner, an outlet at each floor.
  drum(0.08, H + 0.6, -w / 2 - 0.2, (H + 0.6) / 2, d / 2 + 0.2, pipe, 8);
  for (let f = 0; f < storeys; f++) {
    const g = cyl(0.06, 0.06, 0.3, 8);
    g.rotateZ(Math.PI / 2);
    b.add(g, { flat: true, color: pipe, matrix: trs(-w / 2 - 0.05, f * c.storey + 1.0, d / 2 + 0.2) });
    g.dispose();
  }
  // A rappelling davit on the roof, reaching out over the west side.
  at(0.15, 1.8, 0.15, -w / 2 + 0.5, H + 0.9, 0, steel);
  bar(new Vector3(-w / 2 + 0.5, H + 1.8, 0), new Vector3(-w / 2 - 1.2, H + 1.8, 0), 0.12, 0.12, steel);
  // The stair tower on the east side: a landing at each floor, a flight between, its posts, rails and stringers.
  const sw = s.stair, x0 = w / 2, x1 = w / 2 + sw;
  const sx = (x0 + x1) / 2;
  for (const zz of [-d / 2 + 0.1, d / 2 - 0.1]) for (const xx of [x0 + 0.1, x1 - 0.1]) at(0.12, H + 1.1, 0.12, xx, (H + 1.1) / 2, zz, steel);
  for (let f = 1; f <= storeys; f++) {
    const y = f * c.storey;
    const back = f % 2 === 1;
    const lz = back ? -d / 2 + 0.75 : d / 2 - 0.75;
    at(sw, 0.1, 1.5, sx, y, lz, steel);
    at(0.05, 0.05, d, x1 - 0.05, y + 1.0, 0, steel);
    at(0.05, 0.05, d, x1 - 0.05, y + 0.5, 0, steel);
    const fromZ = back ? d / 2 - 1.5 : -d / 2 + 1.5;
    const toZ = back ? -d / 2 + 1.5 : d / 2 - 1.5;
    for (const ex of [x0 + 0.15, x1 - 0.15]) bar(new Vector3(ex, y - c.storey + 0.05, fromZ), new Vector3(ex, y + 0.05, toZ), 0.08, 0.3, steel);
    const steps = 12;
    for (let k = 1; k < steps; k++) {
      const u = k / steps;
      at(sw - 0.35, 0.05, 0.28, sx, y - c.storey + 0.05 + u * c.storey, fromZ + (toZ - fromZ) * u, scaleRgb(steel, 1.3));
    }
    bar(new Vector3(x1 - 0.1, y - c.storey + 1.0, fromZ), new Vector3(x1 - 0.1, y + 1.0, toZ), 0.05, 0.05, steel);
  }
  at(sw, 0.1, 1.5, sx, 0.05, d / 2 - 0.75, steel);
  return b.build();
}

// ---------------------------------------------------------------- drafting tank

export function dropTankSize(params: Record<string, unknown>) {
  const c = T().dropTank;
  const f = params.size;
  const [w, d] = Array.isArray(f) && f.length === 2 ? [num(f[0], c.size[0]), num(f[1], c.size[1])] : c.size;
  return { w, d, height: num(params.height, c.height), water: num(params.water, c.water) };
}

/**
 * A portable folding tank: a steel frame holding up vinyl walls, full of
 * water. The engine drafts from it like the lake (vehicles/waterSources.ts).
 */
export function buildDropTank(_pal: LinearPalette, params: Record<string, unknown> = {}): BufferGeometry {
  const c = T().dropTank;
  const { w, d, height: h, water } = dropTankSize(params);
  const vinyl = hexToLinear(c.vinyl), vDark = hexToLinear(c.vinylDark), frame = hexToLinear(c.frame), wat = hexToLinear(c.water1);
  const b = new GeoBuilder();
  const { at } = kit(b);
  const th = 0.05;
  at(w + 0.3, 0.03, d + 0.3, 0, 0.015, 0, scaleRgb(vDark, 0.6));
  for (const sz of [-1, 1]) at(w, h, th, 0, h / 2, sz * (d / 2 - th / 2), vinyl);
  for (const sx of [-1, 1]) at(th, h, d, sx * (w / 2 - th / 2), h / 2, 0, vinyl);
  // Its rim, a darker band at the foot, the water.
  for (const sz of [-1, 1]) at(w + 0.06, 0.1, 0.12, 0, h, sz * (d / 2), vDark);
  for (const sx of [-1, 1]) at(0.12, 0.1, d + 0.06, sx * (w / 2), h, 0, vDark);
  for (const sz of [-1, 1]) at(w + 0.02, 0.14, th + 0.02, 0, 0.08, sz * (d / 2 - th / 2), vDark);
  for (const sx of [-1, 1]) at(th + 0.02, 0.14, d + 0.02, sx * (w / 2 - th / 2), 0.08, 0, vDark);
  at(w - 2 * th, 0.02, d - 2 * th, 0, water, 0, wat);
  // Frame posts at the corners and the middle of each side, leaning out a little, with braces down to the ground.
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    const x = (px * (w / 2 + 0.06)), z = (pz * (d / 2 + 0.06));
    at(0.06, h + 0.08, 0.06, x, (h + 0.08) / 2, z, frame);
  }
  return b.build();
}

// ---------------------------------------------------------------- small things

export function buildCone(): BufferGeometry {
  const c = T().cone;
  const b = new GeoBuilder();
  const { at } = kit(b);
  const orange = hexToLinear(c.orange), white = hexToLinear(c.white);
  at(c.base, 0.04, c.base, 0, 0.02, 0, scaleRgb(orange, 0.7));
  const body = cone(c.radius, c.height - 0.04, 8);
  b.add(body, { flat: true, color: orange, matrix: trs(0, 0.04 + (c.height - 0.04) / 2, 0) });
  body.dispose();
  const band = cyl(c.radius * 0.52, c.radius * 0.66, 0.12, 8);
  b.add(band, { flat: true, color: white, matrix: trs(0, 0.04 + (c.height - 0.04) * 0.55, 0) });
  band.dispose();
  return b.build();
}

export function buildDrum(_pal: LinearPalette, params: Record<string, unknown> = {}): BufferGeometry {
  const c = T().drum;
  const color = hexToLinear(c.colors[Math.abs(Math.round(Number(params.color ?? 0))) % c.colors.length]);
  const b = new GeoBuilder();
  const { drum } = kit(b);
  drum(c.radius, c.height, 0, c.height / 2, 0, color);
  for (const y of [0.02, c.height / 3, (2 * c.height) / 3, c.height - 0.02]) drum(c.radius + 0.015, 0.04, 0, y, 0, scaleRgb(color, 0.75));
  drum(c.radius * 0.95, 0.01, 0, c.height + 0.005, 0, scaleRgb(color, 0.8));
  // Scorched, for the ones in the burn pit.
  if (params.burnt) drum(c.radius + 0.005, c.height * 0.45, 0, c.height * 0.775, 0, scaleRgb(color, 0.35));
  return b.build();
}

export function palletStack(params: Record<string, unknown>) {
  const c = T().pallet;
  const n = Math.max(1, Math.round(num(params.count, 4)));
  return { w: c.size[0], d: c.size[2], h: n * c.size[1], n };
}

export function buildPallets(_pal: LinearPalette, params: Record<string, unknown> = {}): BufferGeometry {
  const c = T().pallet;
  const { n } = palletStack(params);
  const [w, h, d] = c.size;
  const wood = hexToLinear(c.wood);
  const b = new GeoBuilder();
  const { at } = kit(b);
  for (let k = 0; k < n; k++) {
    const y = k * h;
    const shade = scaleRgb(wood, 0.9 + ((k * 37) % 5) * 0.04);
    const jx = ((k * 13) % 5 - 2) * 0.02, jz = ((k * 7) % 5 - 2) * 0.02;
    for (const x of [-w / 2 + 0.05, 0, w / 2 - 0.05]) at(0.1, h * 0.6, d, x + jx, y + h * 0.3, jz, scaleRgb(shade, 0.85));
    for (let i = 0; i < 6; i++) at(w, h * 0.25, 0.12, jx, y + h * 0.875, -d / 2 + 0.06 + i * ((d - 0.12) / 5) + jz, shade);
  }
  return b.build();
}

/** An A-frame drying rack with lengths of hose draped over its top rail. */
export function buildHoseRack(_pal: LinearPalette): BufferGeometry {
  const c = T().hoseRack;
  const wood = hexToLinear(c.wood);
  const b = new GeoBuilder();
  const { at, bar } = kit(b);
  const L = c.length, H = c.height, S = c.spread / 2;
  for (const x of [-L / 2, L / 2]) for (const s of [-1, 1]) bar(new Vector3(x, 0, s * S), new Vector3(x, H, 0), 0.1, 0.1, wood);
  at(L + 0.3, 0.12, 0.12, 0, H, 0, wood);
  for (const s of [-1, 1]) at(L, 0.08, 0.08, 0, 0.5, s * S * 0.78, wood);
  // Hoses hanging down both sides, as flat bands.
  const n = 5;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + 0.35 + (i * (L - 0.7)) / (n - 1);
    const color = hexToLinear(c.hoses[i % c.hoses.length]);
    for (const s of [-1, 1]) bar(new Vector3(x, H + 0.06, s * 0.07), new Vector3(x, 0.35 + (i % 2) * 0.25, s * (0.15 + (i % 3) * 0.04)), 0.1, 0.02, color);
  }
  return b.build();
}

/** A white flagpole with a gilt ball, the flag flying from its top (it sways in the wind). */
export function buildFlagpole(_pal: LinearPalette): BufferGeometry {
  const c = T().flagpole;
  const b = new GeoBuilder();
  const { at, drum } = kit(b);
  const pole = hexToLinear(c.pole);
  at(0.7, 0.3, 0.7, 0, 0.0, 0, scaleRgb(pole, 0.8));
  const g = cyl(0.045, 0.08, c.height, 8);
  b.add(g, { flat: true, color: pole, matrix: trs(0, c.height / 2, 0) });
  g.dispose();
  drum(0.09, 0.14, 0, c.height + 0.07, 0, hexToLinear('#D8B24A'), 8);
  // The flag: stripes along X, a canton at the hoist; its free end swaying more.
  const [fw, fh] = c.flag;
  const top = c.height - 0.15;
  const stripes = 7;
  const sway = (p: Vector3) => Math.max(0, p.x / fw) * c.sway;
  for (let k = 0; k < stripes; k++) {
    const sb = box(fw, fh / stripes, 0.02);
    b.add(sb, { flat: true, color: hexToLinear(k % 2 ? c.white : c.red), matrix: trs(fw / 2 + 0.05, top - (k + 0.5) * (fh / stripes), 0), sway });
    sb.dispose();
  }
  const cb = box(fw * 0.4, fh * (4 / 7), 0.03);
  b.add(cb, { flat: true, color: hexToLinear(c.blue), matrix: trs(fw * 0.2 + 0.05, top - fh * (2 / 7), 0), sway });
  cb.dispose();
  return b.build();
}

/** A straight run of post-and-rail fence `length` m long along local X, centred on the origin. */
export function buildRailFence(_pal: LinearPalette, params: Record<string, unknown> = {}): BufferGeometry {
  const c = T().fence;
  const len = num(params.length, 10);
  const wood = hexToLinear(c.wood);
  const b = new GeoBuilder();
  const { at } = kit(b);
  const n = Math.max(1, Math.round(len / c.postSpacing));
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (i * len) / n;
    const shade = scaleRgb(wood, 0.88 + ((i * 7) % 4) * 0.05);
    at(c.post, c.height + c.sink, c.post, x, (c.height - c.sink) / 2, 0, shade);
  }
  for (const y of [c.height * 0.45, c.height - 0.12]) at(len, c.rail * 1.6, c.rail, 0, y, 0.09, wood);
  return b.build();
}

/** A steel shipping container (training gear store): corrugated sides, doors at its +X end. */
export function buildContainer(_pal: LinearPalette): BufferGeometry {
  const c = T().container;
  const [L, H, W] = c.size;
  const col = hexToLinear(c.color), dark = hexToLinear(c.dark);
  const b = new GeoBuilder();
  const { at } = kit(b);
  at(L, H, W, 0, H / 2, 0, col);
  for (let i = 0; i < Math.floor(L / 0.32); i++) {
    const x = -L / 2 + 0.25 + i * 0.32;
    for (const s of [-1, 1]) at(0.12, H - 0.3, 0.05, x, H / 2, s * (W / 2 + 0.02), dark);
  }
  for (const y of [0.08, H - 0.08]) for (const s of [-1, 1]) at(L + 0.04, 0.16, 0.1, 0, y, s * (W / 2), dark);
  for (const s of [-1, 1]) at(0.06, H - 0.2, W / 2 - 0.08, L / 2 + 0.02, H / 2, s * (W / 4), scaleRgb(col, 1.05));
  for (const z of [-W / 2 + 0.3, -0.2, 0.2, W / 2 - 0.3]) at(0.05, H - 0.3, 0.05, L / 2 + 0.07, H / 2, z, dark);
  at(L - 0.2, 0.06, W - 0.2, 0, H + 0.03, 0, scaleRgb(col, 0.9));
  return b.build();
}

/**
 * The burn prop: a little plywood shed on a frame, a doorway and a window
 * opening, its top scorched from the fires lit in it for hose practice.
 */
export function buildPropHouse(_pal: LinearPalette): BufferGeometry {
  const c = T().propHouse;
  const [w, d] = c.footprint, h = c.height;
  const ply = hexToLinear(c.ply), char = hexToLinear(c.char), frame = hexToLinear(c.frame);
  const b = new GeoBuilder();
  const { at, bar } = kit(b);
  const t = 0.05;
  // Plywood walls on a frame, a doorway in the front and a window in the east side.
  const door = { at: -0.6, w: 0.95, top: 2.0 }, win = { at: 0.2, w: 0.9, y0: 1.0, y1: 1.8 };
  at(door.at + w / 2 - door.w / 2, h, t, (-w / 2 + door.at - door.w / 2) / 2, h / 2, d / 2, ply);
  at(w / 2 - door.at - door.w / 2, h, t, (w / 2 + door.at + door.w / 2) / 2, h / 2, d / 2, ply);
  at(door.w, h - door.top, t, door.at, (h + door.top) / 2, d / 2, ply);
  at(w, h, t, 0, h / 2, -d / 2, scaleRgb(ply, 0.92));
  at(t, h, d, -w / 2, h / 2, 0, scaleRgb(ply, 0.96));
  at(t, h, win.at + d / 2 - win.w / 2, w / 2, h / 2, (-d / 2 + win.at - win.w / 2) / 2, ply);
  at(t, h, d / 2 - win.at - win.w / 2, w / 2, h / 2, (d / 2 + win.at + win.w / 2) / 2, ply);
  at(t, win.y0, win.w, w / 2, win.y0 / 2, win.at, ply);
  at(t, h - win.y1, win.w, w / 2, (h + win.y1) / 2, win.at, ply);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) at(0.1, h + 0.1, 0.1, sx * (w / 2), (h + 0.1) / 2, sz * (d / 2), frame);
  // Soot fanning up from the doorway and the window, where the training fires vented.
  at(door.w + 0.3, 0.35, 0.02, door.at, door.top + 0.17, d / 2 + 0.03, char);
  at(door.w + 0.8, 0.25, 0.02, door.at, h - 0.13, d / 2 + 0.035, scaleRgb(char, 1.4));
  at(0.02, 0.5, win.w + 0.4, w / 2 + 0.03, win.y1 + 0.25, win.at, char);
  // A shed roof, charred along its front edge, sloping to the back.
  bar(new Vector3(0, h + 0.25, d / 2 + 0.2), new Vector3(0, h - 0.05, -d / 2 - 0.2), w + 0.3, 0.06, scaleRgb(char, 1.6));
  at(w - 0.1, 0.03, d - 0.1, 0, 0.02, 0, char);
  return b.build();
}

/** The station's sign by the street: a brick base and piers, a cream board with a red band. */
export function buildStationSign(_pal: LinearPalette): BufferGeometry {
  const c = T().sign;
  const brick = hexToLinear(c.brick), board = hexToLinear(c.board), stripe = hexToLinear(c.stripe);
  const b = new GeoBuilder();
  const { at } = kit(b);
  at(c.width + 0.6, c.base + 0.4, 0.6, 0, (c.base - 0.4) / 2, 0, brick);
  for (const s of [-1, 1]) at(0.45, c.base + c.height + 0.25, 0.5, s * (c.width / 2 + 0.1), (c.base + c.height + 0.25) / 2, 0, brick);
  at(c.width, c.height, 0.18, 0, c.base + c.height / 2, 0, board);
  for (const z of [0.1, -0.1]) at(c.width - 0.3, 0.16, 0.02, 0, c.base + c.height * 0.3, z, stripe);
  at(c.width + 1.2, 0.14, 0.6, 0, c.base + c.height + 0.32, 0, scaleRgb(brick, 0.8));
  return b.build();
}
