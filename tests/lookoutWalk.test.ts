/**
 * Walks a capsule with the game's character controller settings around the
 * lookout tower's colliders. The stair is shut for now (the player goes up
 * and down by interaction): the collider at its foot must hold; from where the
 * climb interaction puts you in the cab, you can walk out of the door and
 * right round the catwalk, held in by the railing.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../src/config';
import { cabFurnitureCollision, lookoutCollision, lookoutLayout } from '../src/world/props/lookoutLayout';
import type { ColliderShape } from '../src/physics/shapes';
import { onTerrain } from '../src/player/movement';

beforeAll(async () => {
  await RAPIER.init();
});

const c = config.buildings.lookout;
const L = lookoutLayout(c);
const p = config.player;
const DT = 1 / 60;
const halfHeight = (p.height - 2 * p.capsuleRadius) / 2;

function addShape(world: RAPIER.World, s: ColliderShape): void {
  let d: RAPIER.ColliderDesc | null = null;
  if (s.kind === 'box') d = RAPIER.ColliderDesc.cuboid(...s.half).setTranslation(...s.center);
  else if (s.kind === 'hull') d = RAPIER.ColliderDesc.convexHull(new Float32Array(s.points));
  else if (s.kind === 'cylinder') d = RAPIER.ColliderDesc.cylinder(s.halfHeight, s.radius).setTranslation(...s.center);
  if (!d) throw new Error(`could not build a ${s.kind} collider`);
  world.createCollider(d);
}

/** A walker on flat ground (y = 0) with the tower's colliders, using the game's controller settings. */
function walker(start: [number, number], floor = 0) {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 1, 50).setTranslation(0, -1, 0));
  for (const s of [...lookoutCollision(L, { catwalk: c.catwalkBlock, furniture: c.interior.blockHeight }), ...cabFurnitureCollision(c)]) addShape(world, s);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(start[0], floor + p.height / 2 + 0.05, start[1]));
  const collider = world.createCollider(RAPIER.ColliderDesc.capsule(halfHeight, p.capsuleRadius), body);
  const kcc = world.createCharacterController(p.skinOffset);
  kcc.setUp({ x: 0, y: 1, z: 0 });
  kcc.enableAutostep(p.autostepHeight, p.autostepMinWidth, false);
  kcc.setMaxSlopeClimbAngle((p.maxSlopeClimbDeg * Math.PI) / 180);
  kcc.setMinSlopeSlideAngle((p.minSlopeSlideDeg * Math.PI) / 180);
  kcc.enableSnapToGround(p.snapToGround);
  kcc.setSlideEnabled(true);
  world.step();
  /** Steps where the controller gave less than half the asked-for horizontal move (snags). */
  let snags = 0;
  let vy = 0;
  let grounded = true;
  const feet = () => {
    const t = body.translation();
    return { x: t.x, y: t.y - p.height / 2, z: t.z };
  };
  /** One fixed step pushing toward direction (dx, dz) at walk speed. As the game does: stick down to the terrain when grounded, else fall. */
  const step = (dx: number, dz: number) => {
    const len = Math.hypot(dx, dz) || 1;
    vy = grounded ? 0 : Math.max(-p.maxFallSpeed, vy - p.gravity * DT);
    // As the game does: pressed onto the terrain (y = 0 here), not onto a structure's floor.
    const dy = grounded ? (onTerrain(feet().y, 0, p) ? -p.groundStick : 0) : vy * DT;
    kcc.computeColliderMovement(collider, { x: (dx / len) * p.walkSpeed * DT, y: dy, z: (dz / len) * p.walkSpeed * DT });
    const m = kcc.computedMovement();
    if (Math.hypot(m.x, m.z) < 0.5 * p.walkSpeed * DT) snags++;
    grounded = kcc.computedGrounded();
    const t = body.translation();
    body.setNextKinematicTranslation({ x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
    world.step();
  };
  /** Take off, as the jump key does (only from the ground). */
  const jump = () => {
    if (!grounded) return;
    vy = p.jumpSpeed;
    grounded = false;
  };
  /** Push toward (dx, dz) for `seconds`, jumping whenever on the ground; the highest the feet got. */
  const bunnyHop = (dx: number, dz: number, seconds: number) => {
    let top = -Infinity;
    for (let i = 0; i < seconds / DT; i++) {
      jump();
      step(dx, dz);
      top = Math.max(top, feet().y);
    }
    return top;
  };
  /** Walk to (x, z); false if not there within `seconds`. */
  const walkTo = (x: number, z: number, seconds = 15) => {
    for (let i = 0; i < seconds / DT; i++) {
      const f = feet();
      if (Math.hypot(x - f.x, z - f.z) < 0.15) return true;
      step(x - f.x, z - f.z);
    }
    return false;
  };
  return { feet, step, walkTo, jump, bunnyHop, snags: () => snags };
}

describe('walking the lookout tower', () => {
  const s = c.stairOffset;
  const H = c.deckHeight;
  const inner = c.cabHalf - c.interior.wall;
  /** A line round the catwalk outside the stair opening and its guard rail. */
  /** The middle of the catwalk, between the cab's sill lip and the railing. */
  const out = (c.cabHalf + c.frame.sillLip + c.deckHalf) / 2;
  const top = L.flights[L.flights.length - 1];
  /** Where the climb interaction leaves you (scripts/build-world.ts): between the stair head and the railing. */
  const past = (c.deckHalf - (top.to[0] * top.dir[0] + top.to[2] * top.dir[1])) / 2;
  const arrival: [number, number] = [top.to[0] + top.dir[0] * past, top.to[2] + top.dir[1] * past];
  const [dx, dz] = L.doorCentre, [ox, oz] = L.doorOut;
  const outside: [number, number] = [dx + ox * 0.55, dz + oz * 0.55];
  const inside: [number, number] = [dx - ox * 0.8, dz - oz * 0.8];

  it('cannot climb the stair: the collider at its foot holds', () => {
    const w = walker([s, 9]);
    expect(w.walkTo(s, L.gate.max[2] + 0.5), 'reaching the gate through the open front bay').toBe(true);
    for (let i = 0; i < 300; i++) w.step(0, -1);
    expect(w.feet().z).toBeGreaterThan(L.gate.max[2]);
    expect(w.feet().y).toBeLessThan(0.1);
    // Jumping at it is no use either: its collider stands far above the feet at the top of a jump.
    expect(c.gateBlock).toBeGreaterThan((p.jumpSpeed * p.jumpSpeed) / (2 * p.gravity) + p.autostepHeight + 0.5);
  });

  it('cannot jump onto the stair round, over or onto the block at its foot', () => {
    const f0 = L.flights[0];
    const across = f0.width / 2 + 0.7;
    // From in front, and from each side at points up the flight, jump at the stair for a while.
    const tries: [[number, number], [number, number]][] = [[[s, L.gate.max[2] + 0.6], [0, -1]]];
    for (const side of [-1, 1]) {
      for (const d of [0.3, 1.2, c.gateDepth - 0.2, c.gateDepth + 0.4, c.gateDepth + 1.2]) {
        const at = [f0.from[0] + f0.dir[0] * d + f0.out[0] * side * across, f0.from[2] + f0.dir[1] * d + f0.out[1] * side * across] as [number, number];
        tries.push([at, [-f0.out[0] * side, -f0.out[1] * side]], [at, [-f0.out[0] * side + f0.dir[0], -f0.out[1] * side + f0.dir[1]]]);
      }
    }
    for (const [start, [ddx, ddz]] of tries) {
      const w = walker(start);
      w.bunnyHop(ddx, ddz, 4);
      for (let i = 0; i < 120; i++) w.step(0, 0);
      expect(w.feet().y, `jumping from ${start.map((v) => v.toFixed(1))} toward ${[ddx, ddz]} ends on the stair`).toBeLessThan(0.1);
    }
    expect(c.gateBlock).toBeGreaterThan((p.jumpSpeed * p.jumpSpeed) / (2 * p.gravity) + p.autostepHeight + 1);
  });

  it('cannot jump off the catwalk: the railing collider stands above any jump', () => {
    expect(c.catwalkBlock).toBeGreaterThan(c.railHeight + (p.jumpSpeed * p.jumpSpeed) / (2 * p.gravity) + p.autostepHeight);
    const w = walker(arrival, H);
    // Jump at the railing all round the catwalk, and over the opening's guard rail.
    const spots: [number, number, number, number][] = [
      [out, dz + 0.3, 1, 0], [out, -out, 1, -1], [0, -out, 0, -1], [-out, -out, -1, -1], [-out, 0, -1, 0], [-out, out, -1, 1], [L.hatch.min[0] - 0.6, out, 1, 0], [L.hatch.min[0] - 0.6, out, 0, 1],
    ];
    for (const [x, z, ddx, ddz] of spots) {
      expect(w.walkTo(x, z), `reaching ${x.toFixed(1)}, ${z.toFixed(1)} (stuck at ${JSON.stringify(w.feet())})`).toBe(true);
      w.bunnyHop(ddx, ddz, 3);
      for (let i = 0; i < 60; i++) w.step(0, 0);
      const f = w.feet();
      expect(f.y, `after jumping at ${ddx}, ${ddz}`).toBeCloseTo(H, 1);
      expect(Math.max(Math.abs(f.x), Math.abs(f.z))).toBeLessThan(c.deckHalf);
    }
  });

  it('cannot walk down the stair from the catwalk: blocked at its head, railed at its foot', () => {
    const w = walker(arrival, H);
    for (let i = 0; i < 240; i++) w.step(-top.dir[0], -top.dir[1]);
    expect(w.feet().x).toBeGreaterThan(L.hatch.max[0]);
    expect(w.feet().y).toBeCloseTo(H, 1);
    // Round the cab the other way to the opening's low end.
    for (const [x, z] of [[out, dz], [out, -out], [-out, -out], [-out, out], [L.hatch.min[0] - 0.6, out]] as const) expect(w.walkTo(x, z), `stuck at ${JSON.stringify(w.feet())}`).toBe(true);
    for (let i = 0; i < 240; i++) w.step(1, 0);
    expect(w.feet().x).toBeLessThan(L.hatch.min[0]);
    expect(w.feet().y).toBeCloseTo(H, 1);
  });

  it('walks from the stair head round the corner to the door, into the cab, and round the catwalk', () => {
    const w = walker(arrival, H);
    const route: [number, number, string][] = [
      [out, dz + 0.3, 'round the corner from the stair head'],
      [...outside, 'outside the door'],
      [...inside, 'through the doorway, past the open door'],
      [-0.9, 1.6, 'across the cab, clear of the fire finder'],
      [...inside, 'back to the door'],
      [...outside, 'back out'],
      [out, -out, 'the back right corner'],
      [-out, -out, 'the back left corner'],
      [-out, out, 'the front left corner'],
      [L.hatch.min[0] - 0.6, out, 'along the front to the stair opening'],
    ];
    for (const [x, z, what] of route) {
      expect(w.walkTo(x, z), `reaching ${what} (stuck at ${JSON.stringify(w.feet())})`).toBe(true);
      expect(w.feet().y, what).toBeCloseTo(H, 1);
    }
  });

  it('walks the catwalk at an even pace: the deck never snags a step', () => {
    const w = walker(arrival, H);
    expect(w.walkTo(out, dz + 0.3)).toBe(true);
    // Straight along the side with the door, then the back: open deck, nothing to bump.
    const before = w.snags();
    for (const [x, z] of [[out, -out], [-out, -out]] as const) {
      const f = w.feet();
      const n = Math.floor(Math.hypot(x - f.x, z - f.z) / (p.walkSpeed * DT)) - 2;
      for (let i = 0; i < n; i++) w.step(x - w.feet().x, z - w.feet().z);
      expect(w.snags() - before, `snagged walking to ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(0);
    }
  });

  it('cannot jump through the ceiling, the roof or onto the fire finder', () => {
    const reach = (p.jumpSpeed * p.jumpSpeed) / (2 * p.gravity);
    // The jump would otherwise put the head through the ceiling and, on the catwalk, nearly into the eaves.
    expect(p.height + reach).toBeGreaterThan(c.interior.ceiling);
    const w = walker(arrival, H);
    for (const [x, z] of [[out, dz + 0.3], outside, inside, [-0.9, 1.6]] as const) expect(w.walkTo(x, z)).toBe(true);
    const inCab = w.bunnyHop(0, 0, 2);
    expect(inCab + p.height, 'head under the ceiling').toBeLessThanOrEqual(L.ceiling.min[1] + 0.02);
    // At the fire finder, from two sides: never on it.
    for (const [x, z] of [[-0.9, 0.9], [0.9, -0.9]] as const) {
      expect(w.walkTo(x, z)).toBe(true);
      w.bunnyHop(-x, -z, 3);
      for (let i = 0; i < 60; i++) w.step(0, 0);
      expect(w.feet().y, 'back on the floor').toBeCloseTo(H, 1);
    }
    // Out on the catwalk, under the eaves.
    for (const [x, z] of [inside, outside, [out, -out]] as const) expect(w.walkTo(x, z)).toBe(true);
    const onCatwalk = w.bunnyHop(0, 0, 2);
    expect(onCatwalk + p.height, 'head under the roof').toBeLessThanOrEqual(L.roof.slab.min[1] + 0.02);
    // Furniture in the cab (the fire finder, the model props) and the window sills collide at least this tall.
    expect(c.interior.blockHeight).toBeGreaterThan(reach + p.autostepHeight + 0.5);
    expect(c.interior.blockHeight).toBeLessThan(c.interior.ceiling);
  });

  it('is held in by the cab walls and the catwalk railing', () => {
    const w = walker(arrival, H);
    for (const [x, z] of [[out, dz + 0.3], outside, inside, [-0.9, 0]] as const) expect(w.walkTo(x, z)).toBe(true);
    // Into the back wall (its windows are open frames; a collider and glass stand in for the panes).
    for (let i = 0; i < 180; i++) w.step(0, -1);
    expect(w.feet().z).toBeGreaterThan(-inner);
    // Back out, round to the back of the catwalk, and push over the edge.
    for (const [x, z] of [inside, outside, [out, -out], [0, -out]] as const) expect(w.walkTo(x, z)).toBe(true);
    for (let i = 0; i < 180; i++) w.step(0, -1);
    expect(w.feet().z).toBeGreaterThan(-c.deckHalf);
    expect(w.feet().y).toBeCloseTo(H, 1);
  });

  it('cannot walk through a low brace from outside', () => {
    // At the back, near a leg, the bottom bay's brace is knee-high: walk straight at it.
    // (Mid-face the X crosses above head height, so you can pass under it there, as in life.)
    const b = walker([c.baseHalf - 1.2, -9]);
    for (let i = 0; i < 300; i++) b.step(0, 1);
    expect(b.feet().z).toBeLessThan(-c.baseHalf + 1);
  });
});
