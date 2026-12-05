import { describe, expect, it } from 'vitest';
import { habitatAt, pickHabitat, type Habitat, type HabitatInputs, type HabitatRules } from '../src/world/habitat';

const rules: HabitatRules = { forestFrom: 0.15, forestTo: 0.55, shoreWidth: 6, trailEdgeWidth: 2, dryness: 0.5, patchGain: 0.6, aspectGain: 0.3, reliefGain: 0.1 };
const base: HabitatInputs = { forest: 0, shore: Infinity, trailEdge: Infinity, relief: 0, aspect: 0, patch: 0.5 };
const h = (): Habitat => ({ forestFloor: 0, meadow: 0, shore: 0, trailEdge: 0, dryness: 0 });
const sum = (x: Habitat) => x.forestFloor + x.meadow + x.shore + x.trailEdge;

describe('habitat', () => {
  it('is open meadow away from everything', () => {
    const x = habitatAt(base, rules, h());
    expect(x.meadow).toBeCloseTo(1);
    expect(x.dryness).toBeCloseTo(0.5);
  });

  it('weights always sum to one', () => {
    for (const forest of [0, 0.3, 1])
      for (const shore of [-2, 0, 3, Infinity])
        for (const trailEdge of [-1, 0, 1, Infinity]) expect(sum(habitatAt({ ...base, forest, shore, trailEdge }, rules, h()))).toBeCloseTo(1);
  });

  it('puts the shore first, then the trail edge, then forest', () => {
    expect(habitatAt({ ...base, forest: 1, shore: 0.5, trailEdge: 0.2 }, rules, h()).shore).toBeGreaterThan(0.9);
    expect(habitatAt({ ...base, forest: 1, trailEdge: 0.1 }, rules, h()).trailEdge).toBeGreaterThan(0.9);
    expect(habitatAt({ ...base, forest: 1 }, rules, h()).forestFloor).toBeCloseTo(1);
    // In the water or on the trail itself: neither band.
    expect(habitatAt({ ...base, shore: -1, trailEdge: -1 }, rules, h()).meadow).toBeCloseTo(1);
  });

  it('dries sunny knolls and greens hollows, shade and water', () => {
    const d = (i: Partial<HabitatInputs>) => habitatAt({ ...base, ...i }, rules, h()).dryness;
    expect(d({ aspect: 1, relief: 2 })).toBeGreaterThan(d({}));
    expect(d({ aspect: -1, relief: -2 })).toBeLessThan(d({}));
    expect(d({ forest: 1 })).toBeLessThan(d({}));
    expect(d({ shore: 1 })).toBeLessThan(d({}));
  });

  it('picks habitats by weight', () => {
    const x: Habitat = { shore: 0.2, trailEdge: 0.1, forestFloor: 0.3, meadow: 0.4, dryness: 0 };
    expect(pickHabitat(x, 0.1)).toBe('shore');
    expect(pickHabitat(x, 0.25)).toBe('trailEdge');
    expect(pickHabitat(x, 0.5)).toBe('forestFloor');
    expect(pickHabitat(x, 0.9)).toBe('meadow');
  });
});
