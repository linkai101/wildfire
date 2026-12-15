/**
 * The town's fire station (prop type `firehouse`), built from its layout
 * (firehouseLayout.ts): a brick apparatus hall with its gable to the street,
 * the crew's quarters beside it, a hose tower, and the hall's fittings inside.
 * Low-poly and flat-coloured like the rest of the town; an original design.
 * Origin at the footprint's centre on the ground, +Z the front.
 */
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { config } from '../../config';
import { hexToLinear, type RGB } from '../../art/color';
import type { LinearPalette } from '../fields';
import { GeoBuilder, beam, box, cone, cyl, scaleRgb, trs } from './geomKit';
import { firehouseLayout, type Box } from './firehouseLayout';

/** A convex polygon (x, y points, counter-clockwise seen from +Z) extruded `depth` along Z, centred on z = 0. */
export function prismXY(pts: [number, number][], depth: number): BufferGeometry {
  const zf = depth / 2, zb = -depth / 2;
  const p: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => p.push(...a, ...b, ...c);
  for (let i = 1; i < pts.length - 1; i++) {
    tri([pts[0][0], pts[0][1], zf], [pts[i][0], pts[i][1], zf], [pts[i + 1][0], pts[i + 1][1], zf]);
    tri([pts[0][0], pts[0][1], zb], [pts[i + 1][0], pts[i + 1][1], zb], [pts[i][0], pts[i][1], zb]);
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    tri([a[0], a[1], zf], [a[0], a[1], zb], [b[0], b[1], zb]);
    tri([a[0], a[1], zf], [b[0], b[1], zb], [b[0], b[1], zf]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  return g;
}

/** Adds boxes and other parts to a builder in station space. */
function adder(b: GeoBuilder) {
  const at = (w: number, h: number, d: number, x: number, y: number, z: number, color: RGB, rotY = 0) => {
    const g = box(w, h, d);
    b.add(g, { flat: true, color, matrix: trs(x, y, z, rotY) });
    g.dispose();
  };
  const fill = (bx: Box, color: RGB) => at(bx.max[0] - bx.min[0], bx.max[1] - bx.min[1], bx.max[2] - bx.min[2], (bx.min[0] + bx.max[0]) / 2, (bx.min[1] + bx.max[1]) / 2, (bx.min[2] + bx.max[2]) / 2, color);
  /** A roof plane from (a) to (b), `width` across, `thick` thick. */
  const plane = (a: Vector3, b2: Vector3, width: number, thick: number, color: RGB) => {
    const { geo, matrix } = beam(a, b2, width, thick);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };
  return { at, fill, plane };
}

export function buildFirehouse(pal: LinearPalette, params: Record<string, unknown> = {}): BufferGeometry {
  const c = config.buildings.firehouse;
  const col = c.colors;
  const L = firehouseLayout(paramsBays(c, params));
  const C = {
    brick: hexToLinear(col.brick), brickDark: hexToLinear(col.brickDark), quarters: hexToLinear(col.quarters), trim: hexToLinear(col.trim),
    roof: hexToLinear(col.roof), door: hexToLinear(col.door), doorDark: hexToLinear(col.doorDark), glass: hexToLinear(col.doorGlass),
    floor: hexToLinear(col.floor), inside: hexToLinear(col.inside), steel: hexToLinear(col.steel),
    locker: hexToLinear(col.locker), turnout: hexToLinear(col.turnout), pants: hexToLinear(col.turnoutPants), helmet: hexToLinear(col.helmet),
    hose: hexToLinear(col.hose), wood: hexToLinear(col.wood), board: hexToLinear(col.board), chair: hexToLinear(col.chair), lamp: hexToLinear(col.lamp),
    emblem: hexToLinear(col.emblem), plinth: hexToLinear(config.buildings.trim),
  };
  const b = new GeoBuilder();
  const { at, fill, plane } = adder(b);
  const t = c.wall;
  const { hall: H, inner: I } = L;
  const sink = config.buildings.plinthDepth;

  // ---------------------------------------------------------------- the hall
  // Walls: brick outside, a pale wash inside (each wall box is brick; thin inner skins colour the inside).
  for (const w of L.walls) fill(w, C.brick);
  const skin = 0.02;
  const inH = H.eave - 0.01;
  // Inner skins: back, party wall, east wall (around its door), front (around the doors).
  fill({ min: [I.x0, c.slabTop, I.z0], max: [I.x1, inH, I.z0 + skin] }, C.inside);
  fill({ min: [I.x0, c.slabTop, I.z0], max: [I.x0 + skin, inH, I.z1] }, C.inside);
  {
    const sa = L.sideDoor.z - L.sideDoor.width / 2, sb = L.sideDoor.z + L.sideDoor.width / 2;
    fill({ min: [I.x1 - skin, c.slabTop, I.z0], max: [I.x1, inH, sa] }, C.inside);
    fill({ min: [I.x1 - skin, L.sideDoor.height, sa], max: [I.x1, inH, sb] }, C.inside);
    fill({ min: [I.x1 - skin, c.slabTop, sb], max: [I.x1, inH, I.z1] }, C.inside);
  }
  for (const w of L.walls) if (w.min[2] >= I.z1 - 1e-6) fill({ min: [Math.max(w.min[0], I.x0), Math.max(w.min[1], c.slabTop), I.z1 - skin], max: [Math.min(w.max[0], I.x1), inH, I.z1] }, C.inside);
  // Plinth under the walls (not across the door openings), a soldier course at the eaves, quoins at the corners.
  const ph = config.buildings.plinthHeight;
  for (const w of L.walls) {
    if (w.min[1] > 0) continue;
    const isFront = w.min[2] >= I.z1 - 1e-6;
    fill({ min: [w.min[0] - 0.06, -sink, w.min[2] - (isFront ? 0 : 0.06)], max: [w.max[0] + 0.06, ph, w.max[2] + 0.06] }, C.brickDark);
  }
  // (Front and back wrap the east corner and stand a hair proud of the west face, so no face of it lies flush with another's.)
  const soldier = { y0: H.eave - 0.45, y1: H.eave - 0.2 };
  for (const [x0, x1, z0, z1] of [[H.x0 - 0.005, H.x1 + 0.08, H.z1 - 0.01, H.z1 + 0.08], [H.x0 - 0.005, H.x1 + 0.08, H.z0 - 0.08, H.z0 + 0.01], [H.x1 - 0.01, H.x1 + 0.08, H.z0, H.z1]] as const)
    fill({ min: [x0, soldier.y0, z0], max: [x1, soldier.y1, z1] }, C.trim);
  // Quoins: blocks alternating long and short round each corner, standing just proud of both faces.
  for (const x of [H.x0, H.x1]) for (const z of [H.z0, H.z1]) {
    const sx = x === H.x0 ? 1 : -1, sz = z === H.z0 ? 1 : -1;
    for (let k = 0; k < 8; k++) {
      const y = ph + 0.3 + k * 0.7;
      // Stop short of the soldier course (a block running into it would flicker where their faces meet).
      if (y + 0.32 > soldier.y0 - 0.02) break;
      const [ax, az] = k % 2 === 0 ? [0.7, 0.4] : [0.4, 0.7];
      // On the front or back face (along x), then on the side face (along z).
      fill({ min: [Math.min(x, x + sx * ax), y, Math.min(z, z - sz * 0.04)], max: [Math.max(x, x + sx * ax), y + 0.32, Math.max(z, z - sz * 0.04)] }, C.brickDark);
      fill({ min: [Math.min(x, x - sx * 0.04), y, Math.min(z, z + sz * az)], max: [Math.max(x, x - sx * 0.04), y + 0.32, Math.max(z, z + sz * az)] }, C.brickDark);
    }
  }

  // Bay doors: a trim casing; open doors show their rolled-up drum, shut ones their panels and a band of glass.
  // The casing stands wholly in front of the wall, so its sides and underside are not flush with the opening's.
  for (const d of L.doors) {
    const x0 = d.x - d.width / 2, x1 = d.x + d.width / 2, z = H.z1;
    const j = c.bayDoor.jamb, cz = z + 0.085;
    at(j, d.height + j, 0.16, x0 - j / 2, (d.height + j) / 2, cz, C.trim);
    at(j, d.height + j, 0.16, x1 + j / 2, (d.height + j) / 2, cz, C.trim);
    at(d.width + 2 * j, j, 0.16, d.x, d.height + j / 2, cz, C.trim);
    if (d.open) {
      at(d.width - 0.1, 0.55, 0.55, d.x, d.height - 0.3, I.z1 - 0.3, C.doorDark);
    } else {
      at(d.width, d.height, 0.08, d.x, d.height / 2, z - t / 2, C.door);
      for (let k = 1; k < 8; k++) at(d.width, 0.04, 0.1, d.x, (k / 8) * d.height, z - t / 2, C.doorDark);
      const n = 4;
      for (let k = 0; k < n; k++) at(d.width / n - 0.25, 0.42, 0.1, x0 + (k + 0.5) * (d.width / n), d.height * 0.62, z - t / 2 + 0.015, C.glass);
    }
  }
  // The walk-in door: casing, the door standing open against the inside of the wall.
  {
    const s = L.sideDoor;
    const x = H.x1;
    at(0.16, s.height + 0.15, 0.15, x + 0.04, (s.height + 0.15) / 2, s.z - s.width / 2 - 0.07, C.trim);
    at(0.16, s.height + 0.15, 0.15, x + 0.04, (s.height + 0.15) / 2, s.z + s.width / 2 + 0.07, C.trim);
    at(0.16, 0.15, s.width + 0.3, x + 0.04, s.height + 0.07, s.z, C.trim);
    at(s.width - 0.05, s.height - 0.05, 0.05, I.x1 - s.width / 2, s.height / 2, s.z + s.width / 2 + 0.05, C.door);
  }
  // A row of windows high on the east wall and a closed door in the back wall.
  for (const z of [-1, 2.5, 6]) {
    at(0.12, 1.0, 1.6, H.x1 + 0.03, H.eave - 1.6, z, C.trim);
    at(0.14, 0.8, 1.4, H.x1 + 0.03, H.eave - 1.6, z, C.glass);
  }
  at(1.1, 2.2, 0.1, 9.2, 1.1 + c.slabTop, H.z0 - 0.03, scaleRgb(C.door, 0.8));

  // (The floor is the concrete apron run in under the hall; see config.buildings.firehouse.slabTop.)
  // Gable and roof: the gable walls over the front and back, two roof planes with an overhang, and the ridge.
  {
    const half = (H.x1 - H.x0) / 2, mid = (H.x0 + H.x1) / 2, rise = H.ridge - H.eave;
    for (const z of [H.z1 - t / 2, H.z0 + t / 2]) {
      const g = prismXY([[-half, 0], [half, 0], [0, rise]], t);
      b.add(g, { flat: true, color: C.brick, matrix: trs(mid, H.eave, z) });
      g.dispose();
      const gi = prismXY([[-half + t, 0], [half - t, 0], [0, rise - t]], 0.02);
      b.add(gi, { flat: true, color: C.inside, matrix: trs(mid, H.eave, z + (z > 0 ? -t / 2 - 0.01 : t / 2 + 0.01)) });
      gi.dispose();
    }
    const o = c.hall.overhang, len = H.z1 - H.z0 + 2 * o, k = c.hall.pitch;
    for (const s of [-1, 1]) {
      const a = new Vector3(mid + s * (half + o), H.eave - o * k + 0.12, 0);
      const r = new Vector3(mid, H.ridge + 0.12, 0);
      plane(a, r, len, 0.2, C.roof);
      // A pale ceiling under it, inside the walls.
      const drop = 0.15, inX = half - t;
      plane(new Vector3(mid + s * inX, H.ridge + 0.12 - inX * k - drop, 0), new Vector3(mid, H.ridge + 0.12 - drop, 0), H.z1 - H.z0 - 2 * t, 0.04, scaleRgb(C.inside, 0.92));
    }
    // The ridge cap a little longer than the roof, so its ends are not flush with the roof's.
    at(0.3, 0.2, len + 0.04, mid, H.ridge + 0.22, 0, scaleRgb(C.roof, 0.8));
    // Bargeboards along the gables.
    for (const z of [H.z1 + o, H.z0 - o]) for (const s of [-1, 1]) plane(new Vector3(mid + s * (half + o), H.eave - o * k - 0.05, z), new Vector3(mid, H.ridge - 0.05, z), 0.1, 0.32, C.trim);
    // On the front gable: a round emblem over a sign board.
    const e = cyl(1.0, 1.0, 0.12, 16);
    e.rotateX(Math.PI / 2);
    b.add(e, { flat: true, color: C.trim, matrix: trs(mid, H.eave + rise * 0.42, H.z1 + 0.06) });
    e.dispose();
    const e2 = cyl(0.78, 0.78, 0.14, 16);
    e2.rotateX(Math.PI / 2);
    b.add(e2, { flat: true, color: C.emblem, matrix: trs(mid, H.eave + rise * 0.42, H.z1 + 0.08) });
    e2.dispose();
    at(4.6, 0.12, 0.2, mid, H.eave + rise * 0.42, H.z1 + 0.1, C.trim);
    at(0.12, 1.25, 0.2, mid, H.eave + rise * 0.42, H.z1 + 0.11, C.trim);
    at(H.x1 - H.x0 - 1.2, 0.85, 0.12, mid, (L.doors[0].height + H.eave - 0.45) / 2 + 0.05, H.z1 + 0.07, C.trim);
    at(H.x1 - H.x0 - 1.5, 0.12, 0.13, mid, (L.doors[0].height + H.eave - 0.45) / 2 - 0.2, H.z1 + 0.08, C.emblem);
    // Inside: tie beams across the hall and hanging lamps.
    for (const z of [-6, -2, 2, 6]) {
      at(H.x1 - H.x0 - 2 * t, 0.22, 0.16, mid, H.eave - 0.2, z, C.wood);
      at(0.12, rise * 0.8, 0.12, mid, H.eave + rise * 0.4 - 0.2, z, C.wood);
    }
    for (const d of L.doors) for (const z of [-4, 0, 4]) {
      at(0.03, 1.2, 0.03, d.x, H.eave - 0.8, z, C.steel);
      const sh = cone(0.32, 0.28, 8);
      b.add(sh, { flat: true, color: C.steel, matrix: trs(d.x, H.eave - 1.5, z) });
      sh.dispose();
      at(0.2, 0.08, 0.2, d.x, H.eave - 1.66, z, C.lamp);
    }
  }

  // ---------------------------------------------------------------- the hall's fittings
  for (const f of L.furniture) {
    const bx = f.box;
    const [x0, y0, z0] = bx.min, [x1, y1, z1] = bx.max;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (f.kind === 'locker') {
      // An open cubby: back, sides, a shelf, the gear hanging in it (coat, trousers, boots) and a helmet on the shelf.
      const w = z1 - z0, d = x1 - x0, h = y1 - y0;
      at(0.04, h, w, x1 - 0.02, y0 + h / 2, cz, C.locker);
      for (const z of [z0 + 0.02, z1 - 0.02]) at(d, h, 0.04, cx, y0 + h / 2, z, C.locker);
      at(d, 0.04, w, cx, y0 + h - 0.35, cz, C.locker);
      at(d, 0.06, w, cx, y0 + 0.03, cz, C.locker);
      at(0.28, 0.75, w * 0.62, x1 - 0.2, y0 + 1.15, cz, C.turnout);
      at(0.24, 0.62, w * 0.5, x1 - 0.24, y0 + 0.5, cz, C.pants);
      at(0.3, 0.2, w * 0.6, x0 + 0.22, y0 + 0.13, cz, scaleRgb(C.pants, 0.6));
      const hm = cyl(0.15, 0.17, 0.16, 8);
      b.add(hm, { flat: true, color: (Math.round(cz * 7) & 1) ? C.helmet : C.turnout, matrix: trs(x1 - 0.3, y0 + h - 0.24, cz) });
      hm.dispose();
    } else if (f.kind === 'hoseShelf') {
      // Two shelves of rolled hose.
      const h = y1 - y0, d = z1 - z0;
      for (const x of [x0 + 0.05, x1 - 0.05]) at(0.08, h, d, x, y0 + h / 2, cz, C.steel);
      for (const y of [y0 + 0.12, y0 + h * 0.55, y1 - 0.04]) at(x1 - x0, 0.05, d, cx, y, cz, C.steel);
      for (const [y, n] of [[y0 + 0.15, 0], [y0 + h * 0.55 + 0.03, 1]] as const) {
        for (let k = 0; k < Math.floor((x1 - x0 - 0.3) / 0.62); k++) {
          const r = cyl(0.27, 0.27, 0.2, 10);
          r.rotateX(Math.PI / 2);
          b.add(r, { flat: true, color: k % 3 === n ? scaleRgb(C.hose, 0.85) : C.hose, matrix: trs(x0 + 0.45 + k * 0.62, y + 0.27, cz) });
          r.dispose();
        }
      }
    } else if (f.kind === 'workbench') {
      const h = y1 - y0, d = z1 - z0;
      at(x1 - x0, 0.06, d, cx, y1 - 0.03, cz, C.wood);
      for (const x of [x0 + 0.08, x1 - 0.08]) for (const z of [z0 + 0.08, z1 - 0.08]) at(0.08, h - 0.06, 0.08, x, y0 + (h - 0.06) / 2, z, C.steel);
      at(x1 - x0 - 0.1, 0.04, d - 0.1, cx, y0 + 0.25, cz, C.wood);
      // A pegboard over it, a toolbox and a vice.
      at(x1 - x0, 1.0, 0.04, cx, y1 + 0.85, z0 + 0.02, scaleRgb(C.wood, 1.2));
      at(0.6, 0.25, 0.3, cx - 0.8, y1 + 0.12, cz, C.helmet);
      at(0.2, 0.18, 0.15, x1 - 0.3, y1 + 0.09, z1 - 0.12, C.steel);
    } else if (f.kind === 'board') {
      // A notice board on the party wall: frame, a pale board, notes pinned on it.
      const h = y1 - y0, w = z1 - z0;
      at(0.06, h + 0.12, w + 0.12, x1 - 0.02, (y0 + y1) / 2, cz, C.wood);
      at(0.07, h, w, x1, (y0 + y1) / 2, cz, C.board);
      const pins = col.boardPins.map(hexToLinear);
      for (let k = 0; k < 9; k++) {
        const u = ((k * 0.37) % 1) * (w - 0.5) - (w - 0.5) / 2, v = ((k * 0.61) % 1) * (h - 0.4) - (h - 0.4) / 2;
        at(0.08, 0.28, 0.22, x1 + 0.01, (y0 + y1) / 2 + v, cz + u, k % 3 ? C.trim : pins[k % pins.length]);
      }
      // A map of the district beside it.
      at(0.05, 1.0, 1.4, x1 - 0.01, (y0 + y1) / 2 + 0.05, cz - w / 2 - 1.0, scaleRgb(C.board, 0.92));
      at(0.06, 0.5, 0.6, x1, (y0 + y1) / 2 + 0.1, cz - w / 2 - 1.1, hexToLinear('#9FB0A0'));
      at(0.06, 0.06, 1.2, x1 + 0.01, (y0 + y1) / 2 - 0.1, cz - w / 2 - 1.0, C.emblem);
    } else if (f.kind === 'chair') {
      // A folding chair facing the board (west): seat, back on the east edge, four legs.
      const s = x1 - x0;
      at(s, 0.05, s, cx, y0 + 0.46, cz, C.chair);
      at(0.05, 0.45, s, x1 - 0.03, y0 + 0.72, cz, C.chair);
      for (const x of [x0 + 0.04, x1 - 0.04]) for (const z of [z0 + 0.04, z1 - 0.04]) at(0.03, 0.45, 0.03, x, y0 + 0.22, z, C.steel);
    }
  }
  // Odds and ends: an extinguisher by the walk-in door, a mop sink, cones stacked by the back wall.
  {
    const ex = cyl(0.09, 0.09, 0.55, 8);
    b.add(ex, { flat: true, color: C.emblem, matrix: trs(I.x1 - 0.15, c.slabTop + 1.0, L.sideDoor.z - L.sideDoor.width / 2 - 0.4) });
    ex.dispose();
    for (let k = 0; k < 4; k++) {
      const cn = cone(0.17, 0.62, 8);
      b.add(cn, { flat: true, color: hexToLinear(config.buildings.training.cone.orange), matrix: trs(6.0, c.slabTop + 0.34 + k * 0.1, I.z0 + 0.4) });
      cn.dispose();
    }
  }

  // ---------------------------------------------------------------- the quarters
  {
    const W = L.wing, o = c.wing.overhang, k = c.wing.pitch;
    const wcx = (W.x0 + W.x1) / 2, wcz = (W.z0 + W.z1) / 2, ww = W.x1 - W.x0, wd = W.z1 - W.z0;
    at(ww + 0.12, ph + sink, wd + 0.12, wcx, ph - (ph + sink) / 2, wcz, C.brickDark);
    at(ww, W.eave - ph, wd, wcx, ph + (W.eave - ph) / 2, wcz, C.quarters);
    // A brick belt between the storeys.
    at(ww + 0.06, 0.25, wd + 0.06, wcx, ph + W.storey, wcz, C.brick);
    // Gable ends (east and west) and the roof (ridge along X).
    const rise = W.ridge - W.eave;
    for (const x of [W.x0, W.x1]) {
      const g = prismXY([[-wd / 2, 0], [wd / 2, 0], [0, rise]], 0.25);
      g.rotateY(Math.PI / 2);
      b.add(g, { flat: true, color: C.quarters, matrix: trs(x + (x === W.x0 ? 0.125 : -0.125), W.eave, wcz) });
      g.dispose();
    }
    for (const s of [-1, 1]) plane(new Vector3(0, W.eave - o * k + 0.12, wcz + s * (wd / 2 + o)).setX(wcx), new Vector3(wcx, W.ridge + 0.12, wcz), ww + 2 * o, 0.2, C.roof);
    at(ww + 2 * o + 0.04, 0.2, 0.3, wcx, W.ridge + 0.22, wcz, scaleRgb(C.roof, 0.8));
    // A chimney.
    at(0.8, 2.0, 0.8, W.x0 + 2.2, W.ridge - 0.2, wcz - 1.6, C.brick);
    at(0.95, 0.15, 0.95, W.x0 + 2.2, W.ridge + 0.85, wcz - 1.6, C.brickDark);
    // Front: the door under a small porch roof, windows on both storeys.
    const zf = W.z1 + 0.03;
    const doorX = W.x1 - 2.4;
    at(1.35, 2.45, 0.1, doorX, ph + 1.2, zf, C.trim);
    at(1.1, 2.25, 0.12, doorX, ph + 1.12, zf, hexToLinear(config.buildings.door));
    at(0.4, 0.5, 0.13, doorX, ph + 1.7, zf + 0.01, C.glass);
    const pr = c.wing.porch;
    const { geo, matrix } = beam(new Vector3(doorX, ph + 3.0, W.z1), new Vector3(doorX, ph + 2.6, W.z1 + pr), 2.6, 0.12);
    b.add(geo, { flat: true, color: C.roof, matrix });
    geo.dispose();
    for (const s of [-1, 1]) at(0.1, 2.6, 0.1, doorX + s * 1.15, ph + 1.3, W.z1 + pr - 0.12, C.trim);
    // The step a little higher than the plinth it meets, and a little wider than the porch posts stand.
    at(2.44, ph + 0.02, pr, doorX, (ph + 0.02) / 2, W.z1 + pr / 2, scaleRgb(C.floor, 0.95));
    const win = (x: number, y: number, z: number, side: 'z' | 'x', s = 1) => {
      if (side === 'z') {
        at(1.3, 1.45, 0.1, x, y, z, C.trim);
        at(1.05, 1.2, 0.12, x, y, z + 0.005 * s, pal.window);
        at(1.03, 0.06, 0.13, x, y, z + 0.006 * s, C.trim);
        at(1.45, 0.1, 0.2, x, y - 0.78, z + 0.05 * s, C.trim);
      } else {
        at(0.1, 1.45, 1.3, x, y, z, C.trim);
        at(0.12, 1.2, 1.05, x + 0.005 * s, y, z, pal.window);
        at(0.13, 0.06, 1.03, x + 0.006 * s, y, z, C.trim);
        at(0.2, 0.1, 1.45, x + 0.05 * s, y - 0.78, z, C.trim);
      }
    };
    for (let f = 0; f < W.storeys; f++) {
      const y = ph + f * W.storey + 1.55;
      for (const x of f === 0 ? [W.x0 + 1.6, W.x0 + 4.1, W.x0 + 6.6] : [W.x0 + 1.6, W.x0 + 4.1, W.x0 + 6.6, doorX]) win(x, y, zf, 'z');
      for (const z of [W.z0 + 2.2, wcz + 1.5, W.z1 - 1.8]) win(W.x0 - 0.03, y, z, 'x', -1);
      for (const x of [W.x0 + 1.8, W.x0 + 4.6]) win(x, y, W.z0 - 0.03, 'z', -1);
    }
  }

  // ---------------------------------------------------------------- the hose tower
  {
    const T = L.tower;
    const tw = T.max[0] - T.min[0], td = T.max[2] - T.min[2], tcx = (T.min[0] + T.max[0]) / 2, tcz = (T.min[2] + T.max[2]) / 2;
    const top = T.max[1];
    at(tw + 0.12, ph + sink, td + 0.12, tcx, ph - (ph + sink) / 2, tcz, C.brickDark);
    at(tw, top, td, tcx, top / 2, tcz, C.brick);
    // Corner piers, belts, tall slot windows and louvres near the top where the hoses hang to dry.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) at(0.35, top, 0.35, tcx + sx * (tw / 2 - 0.12), top / 2, tcz + sz * (td / 2 - 0.12), C.brickDark);
    for (const y of [L.hall.eave - 0.3, top - 2.6]) at(tw + 0.16, 0.25, td + 0.16, tcx, y, tcz, C.trim);
    for (const y of [3.5, 7.5]) {
      at(0.6, 1.6, 0.1, tcx, y, T.min[2] - 0.03, C.trim);
      at(0.45, 1.4, 0.12, tcx, y, T.min[2] - 0.03, pal.window);
      at(0.1, 1.6, 0.6, T.min[0] - 0.03, y + 1.5, tcz, C.trim);
      at(0.12, 1.4, 0.45, T.min[0] - 0.03, y + 1.5, tcz, pal.window);
    }
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      for (let k = 0; k < 4; k++) {
        const y = top - 2.1 + k * 0.42;
        if (nz) at(tw - 1.0, 0.12, 0.2, tcx, y, tcz + nz * (td / 2 + 0.02), scaleRgb(C.brickDark, 0.7));
        else at(0.2, 0.12, td - 1.0, tcx + nx * (tw / 2 + 0.02), y, tcz, scaleRgb(C.brickDark, 0.7));
      }
    }
    at(tw + 0.5, 0.3, td + 0.5, tcx, top + 0.15, tcz, C.trim);
    const cap = cone(Math.hypot(tw, td) / 2 + 0.35, 1.9, 4);
    b.add(cap, { flat: true, color: C.roof, matrix: trs(tcx, top + 0.3 + 0.95, tcz, Math.PI / 4) });
    cap.dispose();
    // A flag staff on the cap.
    at(0.06, 1.6, 0.06, tcx, top + 2.0, tcz, C.trim);
  }
  return b.build();
}

/** The config, with the bay doors' open or shut state from params (`doors: [true, false]`). */
export function paramsBays(c: typeof config.buildings.firehouse, params: Record<string, unknown>) {
  const doors = params.doors;
  if (!Array.isArray(doors)) return c;
  return { ...c, bays: c.bays.map((b, i) => ({ ...b, open: typeof doors[i] === 'boolean' ? (doors[i] as boolean) : b.open })) };
}
