import { describe, expect, it } from 'vitest';
import { dressArea, dressPath, type DressingEnv } from '../src/world/dressing';
import { kitModels, kitSets, resolveModels, styleKey } from '../src/world/kit/manifest';
import type { DressingArea, Level, PathDressing, Vec2 } from '../src/world/levelTypes';

const always: DressingEnv = { accept: () => true };

const area: DressingArea = {
  id: 't',
  center: [10, -20],
  radius: 30,
  seed: 5,
  layers: [
    { models: { oak: 1 }, clusters: 6, perCluster: [1, 2], spread: 6, scale: [0.5, 0.7], spacing: 8, ring: [0.5, 1] },
    { models: { grassWispy: 1 }, clusters: 20, perCluster: [3, 6], spread: 3, scale: [0.4, 0.8] },
  ],
};

describe('kit manifest', () => {
  it('every set member is a known model', () => {
    for (const [set, members] of Object.entries(kitSets)) for (const m of members) expect(kitModels[m], `${set}:${m}`).toBeDefined();
  });

  it('resolves sets, models and unknown names', () => {
    expect(resolveModels('oak')).toEqual(kitSets.oak);
    expect(resolveModels('Rock_Medium_2')).toEqual(['Rock_Medium_2']);
    expect(resolveModels('nope')).toEqual([]);
  });

  it('maps aliased materials to their own style key', () => {
    expect(styleKey('Bush_Common', 'Leaves_TwistedTree')).toBe('Leaves_Chaparral');
    expect(styleKey('TwistedTree_1', 'Leaves_TwistedTree')).toBe('Leaves_TwistedTree');
  });
});

describe('dressing', () => {
  it('is deterministic for a seed', () => {
    expect(dressArea(area, always, 0.1)).toEqual(dressArea(area, always, 0.1));
    const other = dressArea({ ...area, seed: 6 }, always, 0.1);
    expect(other).not.toEqual(dressArea(area, always, 0.1));
  });

  it('keeps clusters inside the area (plus spread) and honours the ring and spacing', () => {
    const items = dressArea(area, always, 0.1);
    const oaks = items.filter((i) => kitSets.oak.includes(i.model));
    expect(oaks.length).toBeGreaterThan(0);
    for (const i of items) expect(Math.hypot(i.x - 10, i.z + 20)).toBeLessThanOrEqual(30 + 6 + 1e-6);
    for (const o of oaks) expect(Math.hypot(o.x - 10, o.z + 20)).toBeGreaterThanOrEqual(15 - 6 - 1e-6);
    for (let a = 0; a < oaks.length; a++)
      for (let b = a + 1; b < oaks.length; b++) expect(Math.hypot(oaks[a].x - oaks[b].x, oaks[a].z - oaks[b].z)).toBeGreaterThanOrEqual(8);
    for (const i of items) {
      expect(i.scale).toBeGreaterThan(0);
      expect(i.scale).toBeLessThanOrEqual(0.8);
    }
  });

  it('places nothing where the ground rules refuse', () => {
    const env: DressingEnv = { accept: (x) => x < 10 };
    const items = dressArea(area, env, 0);
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(i.x).toBeLessThan(10);
    expect(dressArea(area, { accept: () => false }, 0)).toEqual([]);
  });

  it('lines a path at the requested offsets and range', () => {
    const pts: Vec2[] = Array.from({ length: 101 }, (_, i) => [i, 0]);
    const pd: PathDressing = { id: 'p', path: 'x', seed: 1, from: 0.5, to: 1, spacing: 2, offset: [1, 2], models: { pebble: 1 }, scale: [1, 1], jitter: 0 };
    const items = dressPath(pd, pts, always, 0);
    expect(items.length).toBeGreaterThan(20);
    for (const i of items) {
      expect(i.x).toBeGreaterThanOrEqual(50 - 1e-6);
      expect(i.x).toBeLessThanOrEqual(100 + 1e-6);
      expect(Math.abs(i.z)).toBeGreaterThanOrEqual(1 - 1e-6);
      expect(Math.abs(i.z)).toBeLessThanOrEqual(2 + 1e-6);
    }
    // Alternates sides by default.
    expect(new Set(items.map((i) => Math.sign(i.z))).size).toBe(2);
    const left = dressPath({ ...pd, sides: 'left' }, pts, always, 0);
    for (const i of left) expect(i.z).toBeGreaterThan(0);
  });

  const mapFiles = Object.entries(import.meta.glob('../src/data/maps/*.json', { eager: true, import: 'default' }));
  /** The world's lake is held by one map; every map's ground has it (worldDef.composeWorld). */
  const worldHasLake = mapFiles.some(([, l]) => !!(l as Level).terrain.lake);
  it.each(mapFiles)('dressing in %s names real paths and models', (_file, data) => {
    const l = data as Level;
    const paths = new Set(l.paths.map((p) => p.id));
    for (const pd of l.dressing?.paths ?? []) expect(paths.has(pd.path) || (pd.path === '@lake' && worldHasLake), pd.id).toBe(true);
    const layers = [...(l.dressing?.areas ?? []).flatMap((a) => a.layers.map((x) => x.models)), ...(l.dressing?.paths ?? []).map((p) => p.models)];
    for (const m of layers) for (const name of Object.keys(m)) expect(resolveModels(name).length, name).toBeGreaterThan(0);
    for (const p of l.props.filter((p) => p.type === 'kit')) expect(resolveModels(String(p.params?.model)).length, p.id).toBeGreaterThan(0);
  });
});
