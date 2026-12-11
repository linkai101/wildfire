import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildHeightfield, transformShape } from '../src/physics/shapes';
import { gridSurfaceHeight } from '../src/world/gridHeight';

beforeAll(async () => {
  await RAPIER.init();
});

/**
 * An asymmetric test surface so row/column mix-ups show up, and not of the form f(x) + g(z) (the x z term):
 * on such a surface every way of splitting a cell into triangles gives the same heights.
 */
const sampler = { height: (x: number, z: number) => 0.3 * x + 0.05 * z * z + 2 * Math.sin(x * 0.7) + 0.1 * x * z };

function castDown(world: RAPIER.World, x: number, z: number): number {
  const hit = world.castRay(new RAPIER.Ray({ x, y: 500, z }, { x: 0, y: -1, z: 0 }), 1000, true);
  if (!hit) throw new Error('no hit');
  return 500 - hit.timeOfImpact;
}

function heightfieldWorld(size: number | [number, number], res: number, center: [number, number] = [0, 0]) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const hf = buildHeightfield(sampler, size, res, center);
  world.createCollider(RAPIER.ColliderDesc.heightfield(hf.nrows, hf.ncols, hf.heights, hf.scale).setTranslation(center[0], 0, center[1]).setRotation(hf.rotation));
  world.step();
  return { world, hf };
}

describe('terrain heightfield', () => {
  const size = 20;
  const res = 2;

  it('matches the sampler at every grid vertex (layout)', () => {
    const { world } = heightfieldWorld(size, res);
    for (let x = -8; x <= 8; x += 2) {
      for (let z = -8; z <= 8; z += 2) {
        // Rays exactly on a vertex can slip through an edge; sample a hair inside.
        expect(castDown(world, x + 1e-4, z + 2e-4)).toBeCloseTo(sampler.height(x + 1e-4, z + 2e-4), 2);
      }
    }
  });

  it('a rectangle off the origin matches the sampler too', () => {
    const { world, hf } = heightfieldWorld([40, 12], res, [30, -10]);
    // Laid out a quarter turn round: local rows along world x, columns along world z.
    expect([hf.nrows, hf.ncols]).toEqual([20, 6]);
    for (let x = 12; x <= 48; x += 4) {
      for (let z = -14; z <= -6; z += 2) expect(castDown(world, x + 1e-4, z + 2e-4)).toBeCloseTo(sampler.height(x + 1e-4, z + 2e-4), 2);
    }
  });

  it('is the terrain mesh between the vertices too: the same triangles (split along x+z)', () => {
    const center: [number, number] = [30, -10];
    const [sx, sz] = [40, 12];
    const { world } = heightfieldWorld([sx, sz], res, center);
    const x0 = center[0] - sx / 2, z0 = center[1] - sz / 2;
    let worst = 0, other = 0;
    for (let i = 0; i < 300; i++) {
      const x = x0 + 1 + ((i * 7.31) % (sx - 2)), z = z0 + 1 + ((i * 3.77) % (sz - 2));
      const hit = castDown(world, x, z);
      worst = Math.max(worst, Math.abs(hit - gridSurfaceHeight(sampler.height, x0, z0, res, x, z)));
      // The other diagonal, which the test surface tells apart.
      const u = (x - x0) / res - Math.floor((x - x0) / res), v = (z - z0) / res - Math.floor((z - z0) / res);
      const xa = x0 + Math.floor((x - x0) / res) * res, za = z0 + Math.floor((z - z0) / res) * res;
      const h = sampler.height;
      const anti = u + v <= 1 ? h(xa, za) + u * (h(xa + res, za) - h(xa, za)) + v * (h(xa, za + res) - h(xa, za)) : h(xa + res, za + res) + (1 - u) * (h(xa, za + res) - h(xa + res, za + res)) + (1 - v) * (h(xa + res, za) - h(xa + res, za + res));
      other = Math.max(other, Math.abs(hit - anti));
    }
    expect(worst).toBeLessThan(2e-3);
    expect(other).toBeGreaterThan(0.1);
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
