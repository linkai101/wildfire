/**
 * A person, low-poly and flat-coloured: a stand-in for the cast until there
 * are proper figures (src/story/Actors.ts stands them in the world). A
 * station uniform: work shirt with a badge, dark trousers, boots, a ball cap.
 * Origin at the feet, +Z the way they face. Colours and height from
 * config.story.actors.
 */
import type { BufferGeometry } from 'three';
import { Vector3 } from 'three';
import { hexToLinear, type RGB } from '../../art/color';
import { GeoBuilder, beam, box, cyl, scaleRgb, trs } from './geomKit';

export interface PersonLook {
  height: number;
  colors: { shirt: string; trousers: string; boots: string; skin: string; hair: string; cap: string; badge: string; belt: string };
}

export function buildPerson(look: PersonLook): BufferGeometry {
  const b = new GeoBuilder();
  const c = Object.fromEntries(Object.entries(look.colors).map(([k, v]) => [k, hexToLinear(v)])) as Record<keyof PersonLook['colors'], RGB>;
  // Proportions for a 1.84 m figure, scaled to the height asked for.
  const k = look.height / 1.84;
  const part = (g: BufferGeometry, color: RGB, x: number, y: number, z: number, rotY = 0) => {
    b.add(g, { flat: true, color, matrix: trs(x * k, y * k, z * k, rotY, k) });
    g.dispose();
  };
  const limb = (a: Vector3, e: Vector3, w: number, d: number, color: RGB) => {
    const { geo, matrix } = beam(a.multiplyScalar(k), e.multiplyScalar(k), w * k, d * k);
    b.add(geo, { flat: true, color, matrix });
    geo.dispose();
  };
  for (const side of [-1, 1]) {
    const x = side * 0.105;
    // Boots, a little long in front; trouser legs, narrowing to the ankle.
    part(box(0.13, 0.1, 0.27), c.boots, x, 0.05, 0.035);
    part(cyl(0.075, 0.062, 0.84, 6), c.trousers, x, 0.52, 0);
    // Arms hang a touch out from the sides: the sleeve, the forearm, the hand.
    limb(new Vector3(side * 0.255, 1.44, 0), new Vector3(side * 0.29, 1.12, 0.015), 0.105, 0.11, c.shirt);
    limb(new Vector3(side * 0.29, 1.13, 0.015), new Vector3(side * 0.3, 0.86, 0.05), 0.085, 0.09, c.shirt);
    part(box(0.075, 0.1, 0.085), c.skin, side * 0.302, 0.8, 0.055);
  }
  // Hips and belt with its buckle, the shirt (broad at the shoulders), the collar open at the neck.
  part(box(0.38, 0.14, 0.24), c.trousers, 0, 0.91, 0);
  part(box(0.4, 0.06, 0.25), c.belt, 0, 0.99, 0);
  part(box(0.06, 0.045, 0.02), c.badge, 0, 0.99, 0.13);
  part(cyl(0.25, 0.2, 0.48, 8), c.shirt, 0, 1.25, 0);
  part(box(0.5, 0.1, 0.25), c.shirt, 0, 1.45, 0);
  part(box(0.16, 0.05, 0.03), scaleRgb(c.shirt, 1.25), 0, 1.5, 0.11);
  // The badge over the heart, and the pocket on the other side.
  part(box(0.055, 0.065, 0.02), c.badge, 0.1, 1.36, 0.115);
  part(box(0.09, 0.1, 0.012), scaleRgb(c.shirt, 0.85), -0.1, 1.34, 0.112);
  // Neck, head, hair a little wider than it under the cap (grey at the temples), a moustache, the cap and its brim.
  part(cyl(0.055, 0.06, 0.08, 6), c.skin, 0, 1.53, 0);
  part(cyl(0.105, 0.095, 0.23, 8), c.skin, 0, 1.675, 0);
  part(box(0.225, 0.06, 0.17), c.hair, 0, 1.72, -0.02);
  part(box(0.08, 0.022, 0.02), c.hair, 0, 1.635, 0.1);
  part(cyl(0.118, 0.113, 0.08, 8), c.cap, 0, 1.81, 0);
  part(box(0.17, 0.018, 0.12), c.cap, 0, 1.78, 0.14);
  return b.build();
}
