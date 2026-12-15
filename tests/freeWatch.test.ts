import { describe, expect, it } from 'vitest';
import { FreeWatch } from '../src/story/freeWatch';

const c = { after: 1, delay: 0.5, hold: 5, walked: 1.6 };
const run = (w: FreeWatch, s: number, held: boolean, moving = false, dt = 0.1) => {
  let on = false;
  for (let t = 0; t < s - 1e-9; t += dt) on = w.update(dt, held, moving);
  return on;
};

describe('free hint', () => {
  it('shows a moment after being let go, then goes', () => {
    const w = new FreeWatch(c);
    expect(run(w, 2, true)).toBe(false);
    expect(run(w, 0.3, false)).toBe(false);
    expect(run(w, 0.5, false)).toBe(true);
    expect(run(w, 5, false)).toBe(false);
  });

  it('does not show at the start, or after a brief hold', () => {
    const w = new FreeWatch(c);
    expect(run(w, 3, false)).toBe(false);
    run(w, 0.5, true);
    expect(run(w, 3, false)).toBe(false);
  });

  it('goes once the player has walked a while, or is held again', () => {
    const w = new FreeWatch(c);
    run(w, 2, true);
    expect(run(w, 1, false)).toBe(true);
    expect(run(w, 1, false, true)).toBe(true);
    expect(run(w, 1, false, true)).toBe(false);
    run(w, 2, true);
    expect(run(w, 1, false)).toBe(true);
    expect(w.update(0.1, true, false)).toBe(false);
  });
});
