import { describe, expect, it } from 'vitest';
import { SurfaceGrid } from '../src/world/surfaceGrid';

describe('surface grid', () => {
  it('finds the highest triangle over a point, across cells', () => {
    const g = new SurfaceGrid(4);
    // A sloped quad from x 0..10 (y 1 at x = 0, 2 at x = 10), z 0..10.
    g.add([0, 1, 0], [10, 2, 0], [10, 2, 10]);
    g.add([0, 1, 0], [10, 2, 10], [0, 1, 10]);
    expect(g.heightAt(5, 5)).toBeCloseTo(1.5);
    expect(g.heightAt(9, 1)).toBeCloseTo(1.9);
    expect(g.heightAt(11, 5)).toBeNull();
    // A raised curb over part of it wins.
    g.add([4, 3, 4], [6, 3, 4], [6, 3, 6]);
    expect(g.heightAt(5.5, 4.5)).toBeCloseTo(3);
    expect(g.heightAt(4.5, 5.5)).toBeCloseTo(1.45);
  });
});
