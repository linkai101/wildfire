/**
 * The nozzle in the player's hand: a combination nozzle (rubber-bumpered
 * body, brass tip, red bail handle on top) with its coupling at the back.
 * Model space: the tip points along -Z (the camera's forward); origin at the
 * grip. `NOZZLE_TIP` and `NOZZLE_BACK` are where water leaves and the hose joins.
 */
import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { config } from '../config';
import { hexToLinear } from '../art/color';
import { GeoBuilder, beam, cyl } from '../world/props/geomKit';

export const NOZZLE_TIP = new Vector3(0, 0, -0.2);
export const NOZZLE_BACK = new Vector3(0, 0, 0.12);

export function buildNozzle(): BufferGeometry {
  const h = config.hose.hand;
  const b = new GeoBuilder();
  const along = (z0: number, z1: number, r0: number, r1: number, color: string, seg = 10) => {
    // A cylinder along Z from z0 to z1 (radius r0 at z0, r1 at z1).
    const g = cyl(r1, r0, Math.abs(z1 - z0), seg);
    b.add(g, { flat: true, color: hexToLinear(color), matrix: new Matrix4().makeTranslation(0, 0, (z0 + z1) / 2).multiply(new Matrix4().makeRotationX(-Math.PI / 2)) });
    g.dispose();
  };
  // The coupling fits over the hose.
  const cr = config.hose.radius + 0.008;
  along(NOZZLE_BACK.z, NOZZLE_BACK.z - 0.05, cr, cr * 0.85, h.coupling);
  along(NOZZLE_BACK.z - 0.05, -0.1, 0.036, 0.034, h.body);
  along(-0.1, -0.16, 0.042, 0.042, h.body);
  along(-0.16, NOZZLE_TIP.z, 0.032, 0.022, h.tip);
  // The bail: a bar over the body on two arms.
  const bar = (a: Vector3, e: Vector3) => {
    const { geo, matrix } = beam(a, e, 0.014, 0.014);
    b.add(geo, { flat: true, color: hexToLinear(h.bail), matrix });
    geo.dispose();
  };
  bar(new Vector3(-0.04, 0, -0.08), new Vector3(-0.04, 0.06, -0.02));
  bar(new Vector3(0.04, 0, -0.08), new Vector3(0.04, 0.06, -0.02));
  bar(new Vector3(-0.04, 0.06, -0.02), new Vector3(0.04, 0.06, -0.02));
  return b.build();
}
