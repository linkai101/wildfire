import { describe, expect, it } from 'vitest';
import { continues, cornersOnLine, findJunctions, junctionCorners, nearestOnLine, ringFillets, type JunctionLine } from '../src/world/junctions';
import type { Vec2 } from '../src/world/levelTypes';

const line = (from: Vec2, to: Vec2, step = 1): Vec2[] => {
  const n = Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / step);
  return Array.from({ length: n + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n] as Vec2);
};
// A main road along x (half 5, walk 3) and a street leaving it toward +z (half 3, walk 1.6).
const main: JunctionLine = { id: 'main', pts: line([-100, 0], [100, 0]), half: 5, sidewalk: 3 };
const street: JunctionLine = { id: 'street', pts: line([0, 0], [0, 60]), half: 3, sidewalk: 1.6 };

describe('junctions', () => {
  it('finds a T where a street starts on a road', () => {
    const [j, ...rest] = findJunctions([main, street]);
    expect(rest).toHaveLength(0);
    expect(j).toMatchObject({ parent: 'main', branch: 'street', atEnd: false });
    expect(j.along).toBeCloseTo(100);
    expect(Math.abs(j.tangent[0])).toBeCloseTo(1);
    expect(j.out[1]).toBeCloseTo(1);
  });

  it('works whichever end of the street meets the road', () => {
    const [j] = findJunctions([main, { ...street, pts: [...street.pts].reverse() }]);
    expect(j.atEnd).toBe(true);
    expect(j.out[1]).toBeCloseTo(1);
  });

  it('ignores roads that run on, or that meet near the parent end', () => {
    const onward: JunctionLine = { id: 'next', pts: line([100, 0], [200, 0]), half: 5, sidewalk: 3 };
    expect(findJunctions([main, onward])).toHaveLength(0);
    expect(continues([main, onward], main, true)).toBe(true);
    expect(continues([main, onward], main, false)).toBe(false);
    const late: JunctionLine = { ...street, pts: line([98, 0], [98, 60]) };
    expect(findJunctions([main, late])).toHaveLength(0);
  });

  it('rounds both corners of a square T with arcs tangent to each asphalt edge', () => {
    const [j] = findJunctions([main, street]);
    const R = 6;
    const corners = junctionCorners(j, 5, 3, R);
    expect(corners).toHaveLength(2);
    for (const k of corners) {
      // Centre R past the main road's edge (z = 5) and R beside the street's (|x| = 3).
      expect(k.centre[1]).toBeCloseTo(5 + R);
      expect(Math.abs(k.centre[0])).toBeCloseTo(3 + R);
      expect(k.tp[1]).toBeCloseTo(5);
      expect(Math.abs(k.tb[0])).toBeCloseTo(3);
      expect(Math.abs(k.corner[0])).toBeCloseTo(3);
      expect(k.corner[1]).toBeCloseTo(5);
      // A quarter turn, the short way round.
      expect(Math.abs(k.a1 - k.a0)).toBeCloseTo(Math.PI / 2);
    }
    expect(Math.sign(corners[0].centre[0])).not.toBe(Math.sign(corners[1].centre[0]));
  });
});

describe('junction corners on curves and turnarounds', () => {
  it('fits each corner to a curving parent: the arc touches its asphalt edge', () => {
    // A parent bending gently (an arc of radius 120 about (0, 120)), a street leaving it at the origin toward +z.
    const pts: Vec2[] = Array.from({ length: 121 }, (_, i) => {
      const a = -Math.PI / 2 + ((i - 60) / 60) * 0.5;
      return [Math.cos(a) * 120, 120 + Math.sin(a) * 120] as Vec2;
    });
    const parent: JunctionLine = { id: 'p', pts, half: 5, sidewalk: 3 };
    const branch: JunctionLine = { id: 'b', pts: line([0, 0], [0, 60]), half: 3, sidewalk: 1.6 };
    const [j] = findJunctions([parent, branch]);
    for (const k of cornersOnLine(j, parent, 3, 6)) {
      // tp lies on the parent's asphalt edge (5 m off its centreline), the arc's centre 6 m beyond.
      const hit = nearestOnLine(k.tp, pts);
      expect(hit.d).toBeCloseTo(5, 1);
      expect(nearestOnLine(k.centre, pts).d).toBeCloseTo(11, 1);
      expect(Math.abs(k.tb[0])).toBeCloseTo(3);
    }
  });

  it('rounds a street into a turnaround', () => {
    const { corners, start } = ringFillets([0, 0], 11, [1, 0], 3.25, 4);
    expect(start).toBeCloseTo(Math.sqrt(15 ** 2 - 7.25 ** 2));
    for (const k of corners) {
      expect(Math.hypot(k.tp[0], k.tp[1])).toBeCloseTo(11);
      expect(Math.hypot(k.centre[0] - k.tp[0], k.centre[1] - k.tp[1])).toBeCloseTo(4);
      expect(Math.abs(k.tb[1])).toBeCloseTo(3.25);
      expect(k.tb[0]).toBeCloseTo(start);
    }
  });
});
