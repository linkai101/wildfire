import { describe, expect, it } from 'vitest';
import { RepeatWatch } from '../src/core/keyRepeat';

const tune = { lost: 3, min: 0.15, first: 0.5 };

describe('lost keyups', () => {
  it('lets go of the newest key once its repeats stop', () => {
    const w = new RepeatWatch(tune);
    w.down('KeyW', false, 0);
    // The first repeat comes after the system's delay: nothing is known before it.
    expect(w.lost(0.4)).toBeNull();
    w.down('KeyW', true, 0.5);
    expect(w.lost(0.9)).toBeNull();
    for (let t = 0.55; t < 2; t += 0.05) w.down('KeyW', true, t);
    expect(w.lost(2.1)).toBeNull();
    // Three spacings (0.15 s) with none: let go of, once.
    expect(w.lost(2.2)).toBe('KeyW');
    expect(w.lost(3)).toBeNull();
  });

  it('never lets go of a key that has not repeated, a key let go of properly, or one a newer key took the repeats from', () => {
    const w = new RepeatWatch(tune);
    w.down('KeyW', false, 0);
    expect(w.lost(5)).toBeNull();
    for (let t = 0.5; t < 1; t += 0.05) w.down('KeyW', true, t);
    w.up('KeyW');
    expect(w.lost(5)).toBeNull();
    for (let t = 0; t < 1; t += 0.05) w.down('KeyW', t > 0, t);
    // D pressed: it repeats now, W no more (still held, but it cannot be checked).
    w.down('KeyD', false, 1);
    expect(w.lost(1.4)).toBeNull();
    w.down('KeyD', true, 1.5);
    expect(w.lost(1.9)).toBeNull();
    expect(w.lost(2.1)).toBe('KeyD');
  });
});
