import { describe, expect, it } from 'vitest';
import { clampToPolygon, nearestEdge, playAreaOf, pointInPolygon, polygonDistance } from '../src/world/playArea';
import { validateLevel } from '../src/world/levelValidate';
import type { Level, Vec2 } from '../src/world/levelTypes';

/** An L shape (concave), clockwise on the north-up map, and the same points the other way round. */
const L: Vec2[] = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
const L_CCW = [...L].reverse();

describe('play area', () => {
  it('defaults to the map square when a level has none', () => {
    const level = { terrain: { size: 100, center: [50, -20], seed: 1, patches: [] } } as unknown as Level;
    expect(playAreaOf(level)).toEqual([[0, -70], [100, -70], [100, 30], [0, 30]]);
    expect(playAreaOf({ terrain: { ...level.terrain, playArea: L } })).toBe(L);
  });

  it('distance is 0 inside and to the nearest edge outside, also in the notch of a concave shape', () => {
    expect(polygonDistance(L, 5, 5)).toBe(0);
    expect(polygonDistance(L, 25, 5)).toBeCloseTo(5);
    expect(polygonDistance(L, 15, 15)).toBeCloseTo(5);
  });

  it('the inward normal points inside whichever way the points run', () => {
    for (const poly of [L, L_CCW]) {
      const e = nearestEdge(poly, 5, -3);
      expect(e.d).toBeCloseTo(3);
      expect([e.nx, e.nz]).toEqual([expect.closeTo(0), expect.closeTo(1)]);
    }
  });

  it('clamps a point outside, or too near the edge, to `inset` inside the nearest edge', () => {
    for (const poly of [L, L_CCW]) {
      expect(clampToPolygon(poly, 5, 5, 1)).toEqual([5, 5]);
      expect(clampToPolygon(poly, 5, -4, 1)).toEqual([5, 1]);
      expect(clampToPolygon(poly, 5, 0.5, 1)).toEqual([5, 1]);
      const [x, z] = clampToPolygon(poly, 15, 14, 1);
      expect(pointInPolygon(x, z, poly)).toBe(true);
      expect([x, z]).toEqual([expect.closeTo(15), expect.closeTo(9)]);
    }
  });

  it('validation wants 3 or more points, all inside the square', () => {
    const base = { version: 1, biome: 'pineMeadow', defaultArtPreset: 'x', paths: [], zones: [], props: [], markers: [], triggers: [] };
    const terrain = { size: 100, center: [0, 0], seed: 1, patches: [] };
    expect(validateLevel({ ...base, terrain: { ...terrain, playArea: [[0, 0], [10, 0], [0, 10]] } })).toEqual([]);
    expect(validateLevel({ ...base, terrain: { ...terrain, playArea: [[0, 0], [10, 0]] } }).join()).toMatch(/3 or more/);
    expect(validateLevel({ ...base, terrain: { ...terrain, playArea: [[0, 0], [60, 0], [0, 10]] } }).join()).toMatch(/outside the map's square/);
  });
});
