import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { applyQuality, matchesQuality, resolveQuality } from '../src/core/quality';

const levels = config.graphicsQuality;
const fresh = () => structuredClone(config);

describe('graphics quality', () => {
  it('has the default level, and every level sets the same values', () => {
    expect(levels.some((l) => l.id === config.graphicsDefault)).toBe(true);
    const keys = (l: (typeof levels)[number]) => Object.entries(l.settings).flatMap(([s, v]) => Object.keys(v).map((k) => `${s}.${k}`)).sort();
    for (const l of levels) expect(keys(l)).toEqual(keys(levels[0]!));
  });

  it('keeps High in step with the config sections', () => {
    const high = levels.find((l) => l.id === 'high')!;
    expect(matchesQuality(config, high.settings)).toBe(true);
  });

  it('applies a level and notices when a value moves off it', () => {
    const c = fresh();
    const low = levels.find((l) => l.id === 'low')!;
    applyQuality(c, low.settings);
    expect(c.render.renderScale).toBe(low.settings.render.renderScale);
    expect(c.grass.radius).toBe(low.settings.grass.radius);
    expect(c.grass.cell).toBe(config.grass.cell); // other keys untouched
    expect(matchesQuality(c, low.settings)).toBe(true);
    c.render.renderScale = 0.4;
    expect(matchesQuality(c, low.settings)).toBe(false);
  });

  it('starts on the URL level, else the saved one, else an old saved render scale, else the default', () => {
    expect(resolveQuality(levels, 'low', { quality: 'medium' }, 'HIGH').id).toBe('high');
    expect(resolveQuality(levels, 'low', { quality: 'medium' }, 'nope').id).toBe('medium');
    expect(resolveQuality(levels, 'low', { renderScale: 1 }).id).toBe('high');
    expect(resolveQuality(levels, 'low', { renderScale: 0.33 }).id).toBe('low');
    expect(resolveQuality(levels, 'low', null).id).toBe('low');
    expect(() => resolveQuality(levels, 'ultra', null)).toThrow();
  });

  it('keeps grass fading inside its radius at every level', () => {
    for (const l of levels) expect(l.settings.grass.fadeStart).toBeLessThan(l.settings.grass.radius);
  });
});
