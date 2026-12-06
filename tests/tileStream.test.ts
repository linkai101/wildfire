import { describe, expect, it } from 'vitest';
import { TileStream } from '../src/world/tileStream';

describe('TileStream', () => {
  const make = (cost: number) => {
    let clock = 0;
    const built: string[] = [];
    const ts = new TileStream<string>({
      tile: 10,
      now: () => clock,
      build: (tx, tz) => {
        clock += cost;
        built.push(`${tx},${tz}`);
        return `${tx},${tz}`;
      },
    });
    return { ts, built };
  };

  it('builds nearest tiles first, within the budget, at least one per call', () => {
    const { ts, built } = make(5);
    expect(ts.update(5, 5, 15, 1)).toBe(true);
    expect(built).toEqual(['0,0']);
    ts.update(5, 5, 15, 12);
    expect(built.length).toBe(4);
    expect(ts.pending).toBeGreaterThan(0);
    while (ts.pending) ts.update(5, 5, 15, 100);
    expect(ts.ready()[0]).toBe('0,0');
  });

  it('reports no change once everything in range is built and the centre tile is unchanged', () => {
    const { ts } = make(0);
    ts.update(5, 5, 15, 100);
    expect(ts.update(6, 6, 15, 100)).toBe(false);
    expect(ts.update(15, 5, 15, 100)).toBe(true);
  });

  it('reuses cached tiles when coming back', () => {
    const { ts, built } = make(0);
    ts.update(5, 5, 15, 100);
    const n = built.length;
    ts.update(25, 5, 15, 100);
    ts.update(5, 5, 15, 100);
    expect(built.length).toBeLessThan(n * 2);
    expect(new Set(built).size).toBe(built.length);
  });
});
