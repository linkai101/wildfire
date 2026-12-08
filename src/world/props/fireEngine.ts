/**
 * A wildland fire engine, built procedurally in the world's low-poly,
 * flat-coloured style (original design: no markings or logos). A crew cab
 * behind a long hood, a compartment body with roll-up doors, the pump panel
 * at the back, a hose reel, hard suction hoses and a ladder on top, a light
 * bar on the cab roof.
 *
 * The wheels are a separate geometry (`buildFireEngineWheel`), so a view can
 * spin and steer them. Dimensions come from config.vehicles.fireEngine and
 * src/vehicles/fireEngineLayout.ts (shared with the colliders and ports).
 * Model space: metres, origin on the ground under the middle, +Z forward, +X
 * the driver's (left) side.
 */
import { type BufferGeometry, ExtrudeGeometry, Matrix4, Shape, Vector3 } from 'three';
import { config } from '../../config';
import { hexToLinear, type RGB } from '../../art/color';
import { fireEngineLayout } from '../../vehicles/fireEngineLayout';
import { GeoBuilder, beam, box, cyl, trs } from './geomKit';

type Colors = Record<keyof typeof config.vehicles.fireEngine.colors, RGB>;

function colors(): Colors {
  const out = {} as Colors;
  for (const [k, v] of Object.entries(config.vehicles.fireEngine.colors)) out[k as keyof Colors] = hexToLinear(v);
  return out;
}

/** A side profile (model z, y pairs) extruded across x from -width/2 to width/2. */
function profile(points: [number, number][], width: number, x0 = -width / 2): { geo: BufferGeometry; matrix: Matrix4 } {
  const shape = new Shape();
  points.forEach(([z, y], i) => (i ? shape.lineTo(z, y) : shape.moveTo(z, y)));
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geo.deleteAttribute('uv');
  // Shape space (u, v, w) to model (x = -w, y = v, z = u), then across to x0..x0+width.
  const matrix = new Matrix4().makeTranslation(x0 + width, 0, 0).multiply(new Matrix4().makeRotationY(-Math.PI / 2));
  return { geo, matrix };
}

export function buildFireEngine(): BufferGeometry {
  const c = config.vehicles.fireEngine;
  const L = fireEngineLayout(c);
  const k = colors();
  const b = new GeoBuilder();
  const cw = c.cabWidth / 2;
  const bw = c.bodyWidth / 2;
  const hw = c.hood.width / 2;
  const base = c.frameTop - 0.2;
  const { front, rear } = L;
  const nose = c.hood.nose;
  const cab = c.cab;
  const body = c.body;

  /** A box from min to max corners. */
  const slab = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: RGB, rotY = 0) => {
    const g = box(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    b.add(g, { flat: true, color, matrix: trs((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, rotY) });
    g.dispose();
  };
  /** The same box on both sides (x mirrored). */
  const both = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: RGB) => {
    slab(x0, y0, z0, x1, y1, z1, color);
    slab(-x0, y0, z0, -x1, y1, z1, color);
  };
  const addProfile = (pts: [number, number][], width: number, color: RGB, x0?: number) => {
    const { geo, matrix } = profile(pts, width, x0);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };
  const bar = (a: Vector3, e: Vector3, w: number, color: RGB, h = w) => {
    const { geo, matrix } = beam(a, e, w, h);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };
  /** A short cylinder along an axis ('x' or 'z'), centred at (x, y, z). */
  const drum = (x: number, y: number, z: number, r: number, len: number, axis: 'x' | 'z', color: RGB, seg = 8) => {
    const g = cyl(r, r, len, seg);
    const m = new Matrix4().makeTranslation(x, y, z).multiply(axis === 'x' ? new Matrix4().makeRotationZ(Math.PI / 2) : new Matrix4().makeRotationX(Math.PI / 2));
    b.add(g, { flat: true, color, matrix: m });
    g.dispose();
  };

  // ---- Chassis: frame rails, axles, fuel tank.
  slab(-0.5, c.frameTop - 0.3, rear + 0.1, 0.5, c.frameTop, nose - 0.05, k.chassis);
  for (const z of [c.frontAxle, c.rearAxle]) drum(0, c.wheelRadius, z, 0.08, c.track - c.tyreWidth, 'x', k.chassis, 6);
  slab(-0.5, c.wheelRadius - 0.15, c.rearAxle - 0.2, 0.5, c.wheelRadius + 0.2, c.rearAxle + 0.2, k.chassis);
  drum(-(cw - 0.35), c.frameTop - 0.3, 0.2, 0.26, 0.9, 'z', k.aluminium, 8);

  // ---- Cab: a crew cab, the windshield raked back to a flat roof.
  addProfile([[cab.back, base], [cab.windshieldFoot, base], [cab.windshieldFoot, c.hood.back], [cab.windshieldTop, cab.roof], [cab.back + 0.06, cab.roof], [cab.back, cab.roof - 0.06]], c.cabWidth, k.body);
  // The roof painted white, a lip proud of the sides.
  slab(-cw - 0.015, cab.roof - 0.07, cab.back - 0.015, cw + 0.015, cab.roof + 0.015, cab.windshieldTop + 0.02, k.roof);
  // Hood, narrower than the cab, and a fender over each front wheel.
  addProfile([[cab.windshieldFoot - 0.05, base], [nose, base], [nose, c.hood.front - 0.1], [nose - 0.14, c.hood.front], [cab.windshieldFoot - 0.05, c.hood.back]], c.hood.width, k.body);
  const fz0 = c.frontAxle - c.wheelRadius - 0.22;
  const fTop = c.wheelRadius * 2 + 0.3;
  for (const s of [1, -1]) {
    const fw = cw - hw + 0.14;
    const x0 = s > 0 ? hw - 0.02 : -(hw - 0.02) - fw;
    addProfile([[fz0, c.wheelRadius * 2 + 0.06], [fz0, fTop + 0.12], [nose - 0.15, fTop], [nose - 0.02, fTop - 0.2], [nose - 0.02, base + 0.1], [c.frontAxle + c.wheelRadius + 0.08, base + 0.1], [c.frontAxle + c.wheelRadius * 0.55, c.wheelRadius * 2 + 0.06]], fw, k.body, x0);
  }

  // Windows: the windshield, front and rear door glass each side, a small back window above the body.
  {
    const foot = new Vector3(0, c.hood.back + 0.08, cab.windshieldFoot - 0.03);
    const top = new Vector3(0, cab.roof - 0.1, cab.windshieldTop + 0.04);
    const n = new Vector3(0, top.z - foot.z, foot.y - top.y).normalize().multiplyScalar(-0.02);
    bar(foot.clone().add(n), top.clone().add(n), c.cabWidth - 0.24, k.window, 0.03);
  }
  const winLow = c.hood.back + 0.08, winTop = cab.roof - 0.2;
  both(cw + 0.012, winLow, 0.62, cw - 0.01, winTop, cab.windshieldTop - 0.05, k.window);
  both(cw + 0.012, winLow, cab.back + 0.18, cw - 0.01, winTop, 0.45, k.window);
  slab(-cw + 0.3, body.top + 0.12, cab.back - 0.012, cw - 0.3, winTop, cab.back + 0.01, k.window);
  // Door handles, mirrors on arms, running boards under the doors.
  both(cw + 0.025, winLow - 0.12, 0.42, cw - 0.01, winLow - 0.07, 0.58, k.trim);
  both(cw + 0.025, winLow - 0.12, cab.back + 0.2, cw - 0.01, winLow - 0.07, cab.back + 0.36, k.trim);
  for (const s of [1, -1]) {
    const mz = cab.windshieldFoot - 0.12;
    bar(new Vector3(s * cw, winLow + 0.1, mz), new Vector3(s * (cw + 0.28), winLow + 0.2, mz + 0.06), 0.04, k.chassis);
    slab(s * (cw + 0.24), winLow - 0.05, mz - 0.02, s * (cw + 0.33), winLow + 0.42, mz + 0.16, k.chassis);
  }
  both(cw - 0.08, base - 0.12, cab.back + 0.05, cw + 0.16, base - 0.05, cab.windshieldFoot - 0.1, k.trim);

  // Front: grille, headlights, bumper and a brush guard.
  slab(-hw + 0.3, base + 0.35, nose, hw - 0.3, c.hood.front - 0.16, nose + 0.025, k.chassis);
  for (let i = 0; i < 4; i++) {
    const y = base + 0.42 + i * 0.14;
    slab(-hw + 0.32, y, nose + 0.02, hw - 0.32, y + 0.04, nose + 0.04, k.trim);
  }
  both(hw - 0.28, base + 0.62, nose, hw - 0.04, base + 0.84, nose + 0.035, k.headlight);
  slab(-cw - 0.05, base - 0.12, nose, cw + 0.05, base + 0.2, front, k.trim);
  const guardZ = front - 0.04;
  for (const x of [-0.75, -0.3, 0.3, 0.75]) bar(new Vector3(x, base + 0.2, guardZ), new Vector3(x, c.hood.front - 0.05, guardZ - 0.04), 0.06, k.trim);
  bar(new Vector3(-0.85, c.hood.front - 0.05, guardZ - 0.04), new Vector3(0.85, c.hood.front - 0.05, guardZ - 0.04), 0.06, k.trim);

  // Light bar: red ends, a white middle, on a dark base.
  const lbz0 = cab.windshieldTop - 0.4, lbz1 = cab.windshieldTop - 0.12;
  slab(-0.8, cab.roof + 0.01, lbz0, 0.8, cab.roof + 0.07, lbz1, k.chassis);
  both(0.26, cab.roof + 0.07, lbz0 + 0.02, 0.78, cab.roof + 0.19, lbz1 - 0.02, k.lightbarRed);
  slab(-0.26, cab.roof + 0.07, lbz0 + 0.02, 0.26, cab.roof + 0.17, lbz1 - 0.02, k.lightbarWhite);

  // ---- The body: compartments over the rear wheels, skirts before and after them.
  const wz0 = c.rearAxle - c.wheelRadius - 0.12, wz1 = c.rearAxle + c.wheelRadius + 0.12;
  const skirtTop = body.doorBottom - 0.1;
  slab(-bw, skirtTop, rear, bw, body.top, cab.back - 0.03, k.body);
  slab(-bw, base, rear, bw, skirtTop + 0.01, wz0, k.body);
  slab(-bw, base, wz1, bw, skirtTop + 0.01, cab.back - 0.03, k.body);
  // Fender flares over the rear wheels and mud flaps behind them.
  both(bw - 0.05, skirtTop - 0.09, wz0 - 0.02, bw + 0.05, skirtTop + 0.01, wz1 + 0.02, k.chassis);
  const flap = (c.tyreWidth * c.rearTyreScale) / 2;
  both(c.track / 2 - flap, 0.3, wz0 - 0.03, c.track / 2 + flap, base + 0.05, wz0 + 0.01, k.chassis);
  // Roll-up compartment doors, each side.
  const n = Math.max(1, Math.round(body.compartments));
  const dz0 = rear + 0.1, dz1 = cab.back - 0.13;
  const gap = 0.08;
  const dl = (dz1 - dz0 - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const z0 = dz0 + i * (dl + gap), z1 = z0 + dl;
    both(bw - 0.01, body.doorBottom, z0, bw + 0.014, body.doorTop, z1, k.aluminium);
    for (let j = 1; j <= 3; j++) {
      const y = body.doorBottom + ((body.doorTop - body.doorBottom) * j) / 4;
      both(bw + 0.01, y - 0.012, z0 + 0.04, bw + 0.02, y + 0.012, z1 - 0.04, k.aluminiumDark);
    }
    both(bw + 0.01, body.doorBottom + 0.04, (z0 + z1) / 2 - 0.15, bw + 0.03, body.doorBottom + 0.1, (z0 + z1) / 2 + 0.15, k.chassis);
  }
  // A reflective stripe along the skirts and the cab doors.
  const sy0 = base + 0.3, sy1 = base + 0.4;
  both(bw - 0.01, sy0, rear + 0.02, bw + 0.012, sy1, wz0 - 0.02, k.stripe);
  both(bw - 0.01, sy0, wz1 + 0.02, bw + 0.012, sy1, cab.back - 0.05, k.stripe);
  both(cw - 0.01, sy0 + 0.15, cab.back + 0.02, cw + 0.012, sy1 + 0.15, cab.windshieldFoot - 0.02, k.stripe);

  // ---- The back: pump panel, gauges, couplings (at the layout's ports), tail lights, tailboard.
  slab(-bw + 0.16, base + 0.08, rear - 0.04, bw - 0.16, body.top - 0.22, rear + 0.01, k.aluminium);
  for (const x of [-0.45, 0, 0.45]) {
    drum(x, body.top - 0.55, rear - 0.05, 0.11, 0.04, 'z', k.chassis, 10);
    drum(x, body.top - 0.55, rear - 0.07, 0.085, 0.02, 'z', k.lightbarWhite, 10);
  }
  for (const p of L.ports) {
    const [x, y, z] = p.pos;
    if (p.kind === 'discharge') drum(x, y, z + 0.06, 0.06, 0.16, 'z', k.brass, 8);
    else if (p.kind === 'intake' && p.dir[2] !== 0) {
      drum(x, y, z + 0.08, 0.11, 0.14, 'z', k.brass, 10);
      drum(x, y, z + 0.005, 0.125, 0.04, 'z', k.chassis, 10);
    } else if (p.kind === 'intake') {
      drum(x + 0.06, y, z, 0.1, 0.12, 'x', k.brass, 10);
      drum(x - 0.005, y, z, 0.115, 0.03, 'x', k.chassis, 10);
    }
  }
  both(bw - 0.2, base + 0.12, rear - 0.05, bw - 0.03, base + 0.36, rear + 0.01, k.taillight);
  slab(-cw + 0.05, base - 0.16, rear - 0.25, cw - 0.05, base - 0.04, rear + 0.05, k.trim);

  // ---- On top: the booster reel behind the cab, a ladder and two hard suction hoses.
  const reel = L.ports.find((p) => p.kind === 'reel');
  if (reel) {
    const [, ry, rz] = reel.pos;
    drum(0, ry, rz, 0.3, 0.86, 'x', k.hose, 10);
    for (const s of [1, -1]) {
      drum(s * 0.46, ry, rz, 0.4, 0.05, 'x', k.body, 10);
      slab(s * 0.44, body.top, rz - 0.18, s * 0.5, ry, rz + 0.18, k.trim);
    }
  }
  const topZ0 = rear + 0.18, topZ1 = (reel ? reel.pos[2] - 0.5 : cab.back - 0.2);
  for (const x of [0.32, 0.78]) bar(new Vector3(x, body.top + 0.06, topZ0), new Vector3(x, body.top + 0.06, topZ1), 0.05, k.aluminium);
  for (let z = topZ0 + 0.15; z < topZ1 - 0.05; z += 0.32) bar(new Vector3(0.32, body.top + 0.06, z), new Vector3(0.78, body.top + 0.06, z), 0.03, k.aluminium);
  for (const x of [-0.62, -0.92]) {
    drum(x, body.top + 0.08, (topZ0 + topZ1) / 2, 0.07, topZ1 - topZ0 - 0.1, 'z', k.suctionHose, 7);
    for (const z of [topZ0 + 0.06, topZ1 - 0.06]) drum(x, body.top + 0.08, z, 0.085, 0.1, 'z', k.brass, 7);
  }

  return b.build();
}

/**
 * One wheel: tyre, rim and hub cap, centred on its hub with its axle along X.
 * Scale x for a wider (paired) tyre.
 */
export function buildFireEngineWheel(): BufferGeometry {
  const c = config.vehicles.fireEngine;
  const k = colors();
  const b = new GeoBuilder();
  const r = c.wheelRadius;
  const w = c.tyreWidth;
  const rot = new Matrix4().makeRotationZ(Math.PI / 2);
  const add = (radius: number, len: number, color: RGB, seg: number) => {
    const g = cyl(radius, radius, len, seg);
    b.add(g, { flat: true, color, matrix: rot });
    g.dispose();
  };
  add(r, w, k.tyre, 12);
  add(r * 0.6, w + 0.02, k.hub, 10);
  add(r * 0.22, w + 0.07, k.chassis, 6);
  return b.build();
}
