import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildHeightfield, transformShape } from '../src/physics/shapes';

beforeAll(async () => {
  await RAPIER.init();
});

/** An asymmetric test surface so row/column mix-ups show up. */
const sampler = { height: (x: number, z: number) => 0.3 * x + 0.05 * z * z + 2 * Math.sin(x * 0.7) };

function castDown(world: RAPIER.World, x: number, z: number): number {
  const hit = world.castRay(new RAPIER.Ray({ x, y: 100, z }, { x: 0, y: -1, z: 0 }), 200, true);
  if (!hit) throw new Error('no hit');
  return 100 - hit.timeOfImpact;
}

describe('terrain heightfield', () => {
  const size = 20;
  const res = 2;

  it('matches the sampler at every grid vertex (layout)', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const hf = buildHeightfield(sampler, size, res);
    world.createCollider(RAPIER.ColliderDesc.heightfield(hf.nrows, hf.ncols, hf.heights, hf.scale));
    world.step();
    for (let x = -8; x <= 8; x += 2) {
      for (let z = -8; z <= 8; z += 2) {
        // Rays exactly on a vertex can slip through an edge; sample a hair inside.
        expect(castDown(world, x + 1e-4, z + 2e-4)).toBeCloseTo(sampler.height(x, z), 2);
      }
    }
  });

  it('a rectangle off the origin matches the sampler too (rows along z, columns along x)', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const hf = buildHeightfield(sampler, [40, 12], res, [30, -10]);
    expect([hf.ncols, hf.nrows]).toEqual([20, 6]);
    world.createCollider(RAPIER.ColliderDesc.heightfield(hf.nrows, hf.ncols, hf.heights, hf.scale).setTranslation(30, 0, -10));
    world.step();
    for (let x = 12; x <= 48; x += 4) {
      for (let z = -14; z <= -6; z += 2) expect(castDown(world, x + 1e-4, z + 2e-4)).toBeCloseTo(sampler.height(x, z), 2);
    }
  });

  it('splits cells along the x+z diagonal, like the terrain mesh', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const hf = buildHeightfield(sampler, size, res);
    world.createCollider(RAPIER.ColliderDesc.heightfield(hf.nrows, hf.ncols, hf.heights, hf.scale));
    world.step();
    // Cell from (0,0) to (2,2). A point near (x0+1.5, z0+0.5) lies in the
    // triangle (a, e, b) when the diagonal runs a=(x0,z0) -> e=(x1,z1).
    const [x0, z0] = [0, 0];
    const h = (x: number, z: number) => sampler.height(x, z);
    const px = x0 + 1.5;
    const pz = z0 + 0.5;
    const u = (px - x0) / res;
    const v = (pz - z0) / res;
    // Triangle a(0,0) b(1,0) e(1,1) (u >= v): h = a + u (b - a) + v (e - b).
    const diagAE = h(x0, z0) + u * (h(x0 + res, z0) - h(x0, z0)) + v * (h(x0 + res, z0 + res) - h(x0 + res, z0));
    expect(castDown(world, px, pz)).toBeCloseTo(diagAE, 3);
  });
});

describe('collider shapes', () => {
  it('transforms local shapes by rotation and scale like Three.js', () => {
    const t = transformShape({ kind: 'ball', center: [1, 0, 0], radius: 1 }, [10, 0, 0], Math.PI / 2, 2);
    expect(t.kind).toBe('ball');
    if (t.kind !== 'ball') return;
    // Three rotates +X by +90 degrees about Y onto -Z.
    expect(t.center[0]).toBeCloseTo(10, 6);
    expect(t.center[2]).toBeCloseTo(-2, 6);
    expect(t.radius).toBe(2);
  });
});
