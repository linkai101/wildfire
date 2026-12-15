/**
 * The log cabin's collider (src/world/PropRegistry.ts): its walls round a
 * doorway, a roof over them, and the doorway filled with a block the player
 * cannot pass and the hose's water can (`passWater`), so water reaches inside
 * where the door was. Pure: sizes in, shapes out (model space, metres, the
 * door's wall at +z, standing on y = 0 as the baked model does).
 */
import type { ColliderShape } from '../../physics/shapes';

/** In the model's units (cm, before growing): see config.town.logCabin.collider. */
export interface CabinColliderSpec {
  half: number;
  wall: number;
  doorHalf: number;
  doorTop: number;
  wallTop: number;
  roofTop: number;
  /** The model's lowest point (its baked y = 0). */
  base: number;
}

/**
 * `unit`: metres per model unit; `grow`: across (x, z) and up, as the model is grown. With `open` false (the door
 * shut), the doorway is solid to the water too.
 */
export function cabinColliders(s: CabinColliderSpec, unit: number, grow: [number, number], open: boolean): ColliderShape[] {
  const ax = unit * grow[0], up = unit * grow[1];
  // A box between model-space corners (cm), in metres.
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, passWater = false): ColliderShape => ({
    kind: 'box',
    center: [((x0 + x1) / 2) * ax, ((y0 + y1) / 2 - s.base) * up, ((z0 + z1) / 2) * ax],
    half: [((x1 - x0) / 2) * ax, ((y1 - y0) / 2) * up, ((z1 - z0) / 2) * ax],
    ...(passWater ? { passWater: true } : {}),
  });
  const { half: o, wall: t, doorHalf: d, doorTop, wallTop, roofTop, base } = s;
  const i = o - t;
  return [
    box(-o, o, base, wallTop, -o, -i), // back
    box(-o, -i, base, wallTop, -i, i), // sides
    box(i, o, base, wallTop, -i, i),
    box(-o, -d, base, wallTop, i, o), // front, either side of the doorway
    box(d, o, base, wallTop, i, o),
    box(-d, d, doorTop, wallTop, i, o), // over the doorway
    box(-o, o, wallTop, roofTop, -o, o), // the roof
    box(-d, d, base, doorTop, i, o, open), // the doorway
  ];
}
