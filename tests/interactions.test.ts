import { describe, expect, it } from 'vitest';
import { FadeTransition, interactablesFrom, parseInteractTags, pickInteractable } from '../src/core/interactions';
import type { LevelTrigger } from '../src/world/levelTypes';

const tuning = { maxAngleDeg: 40, focusRadius: 0.8 };
const trig = (id: string, position: [number, number, number], tags: string[], shape: 'sphere' | 'box' = 'sphere', size = [2]): LevelTrigger => ({ id, shape, position, size, tags });

describe('interaction tags', () => {
  it('parses interact, goto and prompt; ignores triggers without interact', () => {
    expect(parseInteractTags(['interact', 'goto:tower_cab', 'prompt:Climb up'])).toEqual({ goto: 'tower_cab', prompt: 'Climb up', use: null });
    expect(parseInteractTags(['interact'])).toEqual({ goto: null, prompt: null, use: null });
    expect(parseInteractTags(['interact', 'use:firefinder', 'prompt:Use the fire finder'])).toEqual({ goto: null, prompt: 'Use the fire finder', use: 'firefinder' });
    expect(parseInteractTags(['fireSite', 'goto:x'])).toBeNull();
  });

  it('resolves trigger heights against the ground', () => {
    const list = interactablesFrom([trig('a', [10, 1, 5], ['interact']), trig('b', [0, 0, 0], ['other'])], (x) => x * 2);
    expect(list).toHaveLength(1);
    expect(list[0].center).toEqual([10, 21, 5]);
  });
});

describe('picking an interactable', () => {
  const list = interactablesFrom([trig('door', [0, 1, -1.5], ['interact'], 'sphere', [2.5]), trig('box', [10, 1, 0], ['interact'], 'box', [2, 4, 2])], () => 0);
  const eye: [number, number, number] = [0, 1.6, 0];

  it('needs the eye inside the volume and the view on it', () => {
    expect(pickInteractable(list, eye, [0, 0, -1], tuning)?.id).toBe('door');
    expect(pickInteractable(list, eye, [0, 0, 1], tuning)).toBeNull();
    expect(pickInteractable(list, [0, 1.6, 4], [0, 0, -1], tuning)).toBeNull();
    expect(pickInteractable(list, [10.5, 1.6, 0.5], [0, -1, 0], tuning)?.id).toBe('box');
  });

  it('counts a view ray passing close to the centre, even at a steep angle', () => {
    // Standing over it, looking almost straight down past it.
    const over = interactablesFrom([trig('hatch', [0, 0, 0], ['interact'], 'sphere', [2.5])], () => 0);
    const down: [number, number, number] = [0, -1, 0];
    expect(pickInteractable(over, [0.5, 1.6, 0], down, tuning)?.id).toBe('hatch');
  });

  it('prefers the one nearest the middle of the view', () => {
    const two = interactablesFrom([trig('left', [-1, 1.6, -2], ['interact'], 'sphere', [3]), trig('ahead', [0.2, 1.6, -2], ['interact'], 'sphere', [3])], () => 0);
    expect(pickInteractable(two, eye, [0, 0, -1], { ...tuning, focusRadius: 0 })?.id).toBe('ahead');
  });
});

describe('fade transition', () => {
  it('fades out, swaps once at full black, holds, fades in, finishes once', () => {
    const f = new FadeTransition({ fadeOut: 0.5, hold: 0.2, fadeIn: 0.5 });
    expect(f.start()).toBe(true);
    expect(f.start()).toBe(false);
    let swaps = 0, dones = 0, peak = 0, t = 0, swapAt = -1;
    while (f.busy && t < 5) {
      const r = f.update(1 / 60);
      t += 1 / 60;
      if (r.swap) [swaps, swapAt] = [swaps + 1, t];
      if (r.done) dones++;
      if (r.swap) expect(r.alpha).toBe(1);
      peak = Math.max(peak, r.alpha);
    }
    expect(swaps).toBe(1);
    expect(dones).toBe(1);
    expect(peak).toBe(1);
    expect(swapAt).toBeCloseTo(0.5, 1);
    expect(t).toBeCloseTo(1.2, 1);
    expect(f.update(1).alpha).toBe(0);
  });
});
