import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { cabinColliders } from '../src/world/town/cabinCollider';
import type { ColliderShape } from '../src/physics/shapes';

type Box = Extract<ColliderShape, { kind: 'box' }>;
const c = config.town.logCabin;
const shapes = (open: boolean) => cabinColliders(c.collider, c.scale, c.grow, open) as Box[];
const lo = (b: Box, k: number) => b.center[k] - b.half[k];
const hi = (b: Box, k: number) => b.center[k] + b.half[k];
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

describe('the log cabin collider', () => {
  it('lets the water through the doorway when the door is open, and not when it is shut', () => {
    expect(shapes(true).filter((s) => s.passWater)).toHaveLength(1);
    expect(shapes(false).some((s) => s.passWater)).toBe(false);
  });

  it('puts the doorway where the door is: on the +z wall, door-wide, from the ground to the lintel', () => {
    const [ax, up] = [c.scale * c.grow[0], c.scale * c.grow[1]];
    const d = shapes(true).find((s) => s.passWater)!;
    const k = c.collider;
    expect(lo(d, 0)).toBeCloseTo(-k.doorHalf * ax, 6);
    expect(hi(d, 0)).toBeCloseTo(k.doorHalf * ax, 6);
    expect(lo(d, 1)).toBeCloseTo(0, 6);
    expect(hi(d, 1)).toBeCloseTo((k.doorTop - k.base) * up, 6);
    expect(lo(d, 2)).toBeGreaterThan(0);
    // The rest of the front wall and the lintel close round it, with no gap.
    const front = shapes(true).filter((s) => !s.passWater && near(lo(s, 2), lo(d, 2)) && hi(s, 1) <= (k.wallTop - k.base) * up + 1e-9);
    expect(front.map((s) => [lo(s, 0), hi(s, 0)]).flat().sort((a, b) => a - b)[0]).toBeCloseTo(-k.half * ax, 6);
    expect(front.some((s) => near(hi(s, 0), lo(d, 0)))).toBe(true);
    expect(front.some((s) => near(lo(s, 0), hi(d, 0)))).toBe(true);
    expect(front.some((s) => near(lo(s, 1), hi(d, 1)))).toBe(true);
  });

  it('keeps the inside hollow, so the water reaches the floor', () => {
    const inner = (c.collider.half - c.collider.wall) * c.scale * c.grow[0];
    const top = (c.collider.wallTop - c.collider.base) * c.scale * c.grow[1];
    for (const s of shapes(true)) {
      const e = 1e-6;
      const inside = lo(s, 0) < inner - e && hi(s, 0) > -inner + e && lo(s, 2) < inner - e && hi(s, 2) > -inner + e && lo(s, 1) < top - e;
      expect(inside, JSON.stringify(s)).toBe(false);
    }
  });
});
