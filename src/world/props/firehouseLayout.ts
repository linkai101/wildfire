/**
 * The town's fire station, laid out in station space (origin at the
 * footprint's centre on the ground, +Z the front toward Main Street, +X east).
 * The mesh (`buildFirehouse`) and the colliders (`firehouseCollision`) both
 * read this layout, so what you see is what you walk on. Pure: no Three.js.
 *
 *  - The hall: two apparatus bays under one gable facing the street, roll-up
 *    doors in front (open or shut), a walk-in door in the east wall to the
 *    training ground. Inside, on a concrete slab: the engine's bay, turnout
 *    lockers along the east wall, a hose shelf and a workbench on the back
 *    wall, and the orientation corner in the west bay (a notice board on the
 *    party wall, chairs facing it).
 *  - The quarters: two storeys on the west, set back from the hall's front,
 *    under a gable running east-west. Solid (not walked into).
 *  - The hose tower at the quarters' back corner.
 */

export type Vec3 = [number, number, number];
export interface Box {
  min: Vec3;
  max: Vec3;
}

export interface FirehouseConfig {
  footprint: [number, number];
  wall: number;
  slabTop: number;
  hall: { x: [number, number]; eave: number; pitch: number; overhang: number };
  bays: { x: number; open: boolean }[];
  bayDoor: { width: number; height: number; jamb: number };
  engineBay: number;
  engineZ: number;
  sideDoor: { z: number; width: number; height: number };
  wing: { x: [number, number]; front: number; storeys: number; storey: number; pitch: number; overhang: number; porch: number };
  tower: { x: [number, number]; z: [number, number]; top: number };
  lockers: { z: [number, number]; size: Vec3 };
  hoseShelf: { x: [number, number]; size: Vec3 };
  workbench: { x: [number, number]; size: Vec3 };
  board: { z: number; width: number; height: number; bottom: number };
  chairs: { x: number[]; z: number[]; size: number };
  blockHeight: number;
}

export type FurnitureKind = 'locker' | 'hoseShelf' | 'workbench' | 'board' | 'chair';
export interface Furniture {
  kind: FurnitureKind;
  box: Box;
  /** The way its front faces (a unit vector in x, z). */
  facing: [number, number];
}

export interface FirehouseLayout {
  /** Half the footprint along X and Z. */
  halfW: number;
  halfD: number;
  /** The hall's outer walls (x0..x1, z0..z1), wall height at the eaves and at the ridge. */
  hall: { x0: number; x1: number; z0: number; z1: number; eave: number; ridge: number };
  /** Inside the hall's walls (the front wall's inner face is z1). */
  inner: { x0: number; x1: number; z0: number; z1: number };
  /** The bay doors' openings in the front wall: centre x, width, height, open. */
  doors: { x: number; width: number; height: number; open: boolean }[];
  /** The walk-in door's opening in the east wall: centre z, width, height. */
  sideDoor: { z: number; width: number; height: number };
  /** The solid parts of the hall's walls (openings left out), from the ground to the eaves. */
  walls: Box[];
  /** The hall's floor slab. */
  slab: Box;
  /** The quarters' body (x0..x1, z0..z1) to the eaves, its ridge height (the ridge runs along X). */
  wing: { x0: number; x1: number; z0: number; z1: number; eave: number; ridge: number; storeys: number; storey: number };
  tower: Box;
  furniture: Furniture[];
  /** Where the engine stands, nose to the doors (station space). */
  engine: { x: number; z: number };
}

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({ min: [x0, y0, z0], max: [x1, y1, z1] });

export function firehouseLayout(c: FirehouseConfig): FirehouseLayout {
  const halfW = c.footprint[0] / 2, halfD = c.footprint[1] / 2;
  const t = c.wall;
  const [hx0, hx1] = c.hall.x;
  const eave = c.hall.eave;
  const hall = { x0: hx0, x1: hx1, z0: -halfD, z1: halfD, eave, ridge: eave + ((hx1 - hx0) / 2) * c.hall.pitch };
  const inner = { x0: hx0 + t, x1: hx1 - t, z0: -halfD + t, z1: halfD - t };

  const doors = c.bays.map((b) => ({ x: b.x, width: c.bayDoor.width, height: c.bayDoor.height, open: b.open }));
  const sideDoor = { ...c.sideDoor };
  const walls: Box[] = [];
  // Front wall: piers between the doors, a header over each.
  const edges = [...doors].sort((a, b) => a.x - b.x);
  let x = hx0;
  for (const d of edges) {
    const a = d.x - d.width / 2, b = d.x + d.width / 2;
    if (a > x) walls.push(box(x, 0, inner.z1, a, eave, halfD));
    walls.push(box(a, d.height, inner.z1, b, eave, halfD));
    x = b;
  }
  if (x < hx1) walls.push(box(x, 0, inner.z1, hx1, eave, halfD));
  // Back wall, and the party wall with the quarters (west).
  walls.push(box(hx0, 0, -halfD, hx1, eave, inner.z0));
  walls.push(box(hx0, 0, inner.z0, inner.x0, eave, inner.z1));
  // East wall, with the walk-in door.
  const sa = sideDoor.z - sideDoor.width / 2, sb = sideDoor.z + sideDoor.width / 2;
  walls.push(box(inner.x1, 0, inner.z0, hx1, eave, sa));
  walls.push(box(inner.x1, sideDoor.height, sa, hx1, eave, sb));
  walls.push(box(inner.x1, 0, sb, hx1, eave, inner.z1));

  const slab = box(inner.x0, c.slabTop - 0.4, inner.z0, inner.x1, c.slabTop, halfD);

  const [wx0, wx1] = c.wing.x;
  const wingEave = c.wing.storeys * c.wing.storey + 0.35;
  const wing = { x0: wx0, x1: wx1, z0: -halfD, z1: c.wing.front, eave: wingEave, ridge: wingEave + ((c.wing.front + halfD) / 2) * c.wing.pitch, storeys: c.wing.storeys, storey: c.wing.storey };
  const tower = box(c.tower.x[0], 0, c.tower.z[0], c.tower.x[1], c.tower.top, c.tower.z[1]);

  const floor = c.slabTop;
  const furniture: Furniture[] = [];
  // Turnout lockers along the east wall, facing west.
  {
    const [w, h, d] = c.lockers.size;
    const n = Math.max(1, Math.floor((c.lockers.z[1] - c.lockers.z[0]) / w));
    for (let i = 0; i < n; i++) {
      const z0 = c.lockers.z[0] + i * w;
      furniture.push({ kind: 'locker', box: box(inner.x1 - d, floor, z0, inner.x1, floor + h, z0 + w), facing: [-1, 0] });
    }
  }
  // The hose shelf and the workbench against the back wall, facing the doors.
  {
    const [, h, d] = c.hoseShelf.size;
    furniture.push({ kind: 'hoseShelf', box: box(c.hoseShelf.x[0], floor, inner.z0, c.hoseShelf.x[1], floor + h, inner.z0 + d), facing: [0, 1] });
  }
  {
    const [, h, d] = c.workbench.size;
    furniture.push({ kind: 'workbench', box: box(c.workbench.x[0], floor, inner.z0, c.workbench.x[1], floor + h, inner.z0 + d), facing: [0, 1] });
  }
  // The orientation corner: the board on the party wall, chairs in rows facing it (west).
  furniture.push({ kind: 'board', box: box(inner.x0, floor + c.board.bottom, c.board.z - c.board.width / 2, inner.x0 + 0.08, floor + c.board.bottom + c.board.height, c.board.z + c.board.width / 2), facing: [1, 0] });
  const s = c.chairs.size / 2;
  for (const cx of c.chairs.x) for (const cz of c.chairs.z) furniture.push({ kind: 'chair', box: box(cx - s, floor, cz - s, cx + s, floor + 0.9, cz + s), facing: [-1, 0] });

  return { halfW, halfD, hall, inner, doors, sideDoor, walls, slab, wing, tower, furniture, engine: { x: c.bays[c.engineBay].x, z: c.engineZ } };
}

/** Collider boxes in station space: the hall's walls and slab, the quarters, the tower, and the furniture (at least `blockHeight` tall, so nobody climbs onto it). */
export function firehouseColliders(L: FirehouseLayout, blockHeight: number): Box[] {
  const out: Box[] = [...L.walls, L.slab];
  const w = L.wing;
  out.push(box(w.x0, 0, w.z0, w.x1, w.eave, w.z1));
  out.push(L.tower);
  // A shut bay door fills its opening.
  for (const d of L.doors) if (!d.open) out.push(box(d.x - d.width / 2, 0, L.inner.z1, d.x + d.width / 2, d.height, L.halfD));
  for (const f of L.furniture) {
    // The board hangs on the wall: its thin box is enough.
    if (f.kind === 'board') continue;
    out.push({ min: f.box.min, max: [f.box.max[0], Math.max(f.box.max[1], f.box.min[1] + blockHeight), f.box.max[2]] });
  }
  return out;
}

/** Whether two boxes overlap in plan (x, z), each grown by `pad`. */
export function overlapsPlan(a: Box, b: Box, pad = 0): boolean {
  return a.min[0] - pad < b.max[0] && a.max[0] + pad > b.min[0] && a.min[2] - pad < b.max[2] && a.max[2] + pad > b.min[2];
}
