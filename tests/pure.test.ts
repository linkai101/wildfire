import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { HeightSampler, resampleSpline } from '../src/world/HeightSampler';
import { config } from '../src/config';
import { maps } from './worldData';
const level = maps.trail!;
import presets from '../src/data/art-presets.json';
import type { Level } from '../src/world/levelTypes';
import { hexToLinear, lerpHex, linearToHex } from '../src/art/color';
import { lerpPreset, sunDirection, type ArtPreset } from '../src/art/presetMath';
import { pickWeighted, scatterArea } from '../src/world/scatter';
import { LakeShape, polygonSignedDistance, resampleClosedSpline } from '../src/world/lakeShape';
import { inShadowRect, inViewCone, lodMask, viewConeHalf, type ShadowRect } from '../src/world/vegLod';
import { pointInPolygon } from '../src/world/playArea';
import { validateLevel } from '../src/world/levelValidate';

describe('EventBus', () => {
  it('delivers, unsubscribes and supports once', () => {
    const bus = new EventBus<{ a: number }>();
    const fn = vi.fn();
    const off = bus.on('a', fn);
    bus.emit('a', 1);
    off();
    bus.emit('a', 2);
    expect(fn).toHaveBeenCalledTimes(1);
    const once = vi.fn();
    bus.once('a', once);
    bus.emit('a', 3);
    bus.emit('a', 4);
    expect(once).toHaveBeenCalledWith(3);
    expect(once).toHaveBeenCalledTimes(1);
  });

  it('lets a handler unsubscribe during emit without skipping others', () => {
    const bus = new EventBus<{ a: null }>();
    const calls: string[] = [];
    const offA = bus.on('a', () => {
      calls.push('a');
      offA();
    });
    bus.on('a', () => calls.push('b'));
    bus.emit('a', null);
    bus.emit('a', null);
    expect(calls).toEqual(['a', 'b', 'b']);
  });
});

describe('lake shape', () => {
  const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];

  it('signs the distance to a polygon', () => {
    expect(polygonSignedDistance(5, 5, square)).toBeCloseTo(-5);
    expect(polygonSignedDistance(5, 12, square)).toBeCloseTo(2);
    expect(polygonSignedDistance(10, 3, square)).toBeCloseTo(0);
  });

  it('smooths a closed outline through its control points', () => {
    const loop = resampleClosedSpline(square, 1);
    expect(loop.length).toBeGreaterThan(30);
    for (const p of square) expect(loop.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9)).toBe(true);
  });

  it('caches the field on a grid', () => {
    const big: [number, number][] = [[0, 0], [60, 0], [60, 40], [0, 40]];
    const lake = new LakeShape(big, 2, 20, 1);
    for (const [x, z] of [[30, 20], [5, 5], [-5, 20], [70, 45]]) {
      expect(lake.distance(x, z)).toBeCloseTo(polygonSignedDistance(x, z, lake.loop), 0);
    }
    expect(lake.distance(500, 500)).toBeGreaterThan(20);
    expect(lake.innerReach).toBeGreaterThan(15);
  });
});

describe('HeightSampler', () => {
  const lv = level as unknown as Level;

  it('is deterministic for the same level and config', () => {
    const a = new HeightSampler(lv, config.height);
    const b = new HeightSampler(lv, config.height);
    for (const [x, z] of [[0, 0], [123.4, -56.7], [-480, 480], [150, 50]]) {
      expect(a.height(x, z)).toBe(b.height(x, z));
    }
  });

  it('puts the lake bed below the water and the shore at or above it', () => {
    const s = new HeightSampler(lv, config.height);
    const lake = s.lake!;
    expect(s.waterLevel).not.toBeNull();
    // Somewhere inside is properly deep.
    let deepest = Infinity;
    for (let x = lake.minX; x < lake.maxX; x += 3)
      for (let z = lake.minZ; z < lake.maxZ; z += 3) if (lake.distance(x, z) < 0) deepest = Math.min(deepest, s.height(x, z));
    expect(deepest).toBeLessThan(s.waterLevel! - 1);
    // Points a few metres outside the shoreline are dry.
    for (const [x, z] of lake.loop) {
      const dx = x - lake.center[0];
      const dz = z - lake.center[1];
      const len = Math.hypot(dx, dz) || 1;
      const px = x + (dx / len) * 6;
      const pz = z + (dz / len) * 6;
      if (lake.distance(px, pz) < 3) continue; // concave cove: outward from the centre may be water
      expect(s.height(px, pz)).toBeGreaterThanOrEqual(s.waterLevel! - 1e-6);
    }
  });

  it('flattens trails across their width', () => {
    const s = new HeightSampler(lv, config.height);
    const p = resampleSpline(lv.paths[0].points, 4)[20];
    const w = lv.paths[0].width / 2;
    expect(s.trailWeight(p[0], p[1])).toBeGreaterThan(0.9);
    // Across-path height difference is small on the trail.
    const n = s.normal(p[0], p[1], 0.5);
    expect(n[1]).toBeGreaterThan(0.85);
    expect(Math.abs(s.height(p[0] + w * 0.3, p[1]) - s.height(p[0] - w * 0.3, p[1]))).toBeLessThan(0.6);
  });

  it('measures the distance from a paved road\'s drawn edge (shoulder, or sidewalk)', () => {
    const road = (extra: object) =>
      new HeightSampler({ ...lv, paths: [{ id: 'r', points: [[0, -50], [0, 50]], width: 6, surface: 'paved', ...extra }] } as Level, config.height);
    const open = road({});
    expect(open.pavedEdgeDistance(0, 0, 0.7)).toBeLessThan(0);
    expect(open.pavedEdgeDistance(5, 0, 0.7)).toBeCloseTo(5 - 3 - 0.7, 5);
    const street = road({ sidewalk: 2 });
    expect(street.pavedEdgeDistance(5, 0, 0.7)).toBeCloseTo(0, 5);
    expect(street.pavedEdgeDistance(200, 0, 0.7)).toBe(Infinity);
    // Nothing grows on a sidewalk: it counts as path.
    expect(street.trailWeight(4.5, 0)).toBeGreaterThan(0.9);
  });

  it('ends a parking lot square, not round like a road', () => {
    const lot = (extra: object) =>
      new HeightSampler({ ...lv, paths: [{ id: 'lot', points: [[0, 0], [0, 30]], width: 18, surface: 'paved', ...extra }] } as Level, config.height);
    const road = lot({});
    const park = lot({ parking: {} });
    // Inside the lot both measure from the centreline.
    expect(park.nearestPath(2, 15)!.distance).toBeCloseTo(2, 5);
    // 4 m past the far end: a road's end reaches round over it; a lot's stops at its end line.
    expect(road.nearestPath(0, 34)!.distance).toBeCloseTo(4, 5);
    expect(park.nearestPath(0, 34)!.distance).toBeCloseTo(9 + 4, 5);
    expect(park.pavedEdgeDistance(0, 34, 0)).toBeCloseTo(4, 5);
    // Off a corner: distance from the corner.
    expect(park.pavedEdgeDistance(12, 34, 0)).toBeCloseTo(5, 5);
  });

  it('returns unit normals', () => {
    const s = new HeightSampler(lv, config.height);
    const n = s.normal(37, -91);
    expect(Math.hypot(...n)).toBeCloseTo(1, 6);
  });

  it('keeps the ground continuous where the lake shore clamp ends', () => {
    // A tall mound just past the shore: the clamp used to end in a step.
    const flat = { terrain: { size: 400, seed: 3, patches: [{ kind: 'flatten' as const, center: [0, 0] as [number, number], radius: 400, height: 2, falloff: 0.95 }, { kind: 'raise' as const, center: [100, 0] as [number, number], radius: 80, amount: 30 }], lake: { outline: [[-30, -30], [30, -30], [30, 30], [-30, 30]] as [number, number][] } }, paths: [] };
    const s = new HeightSampler(flat, config.height);
    // A step keeps its full jump at any sample spacing; a continuous slope shrinks with it.
    let worst = 0;
    for (let x = 0; x < 120; x += 0.05) worst = Math.max(worst, Math.abs(s.height(x + 0.05, 0) - s.height(x, 0)));
    expect(worst).toBeLessThan(0.15);
  });
});

describe('building pads', () => {
  // A smoothed road climbing a hill, ending beside a summit pad.
  const mk = (overPaths: boolean) => ({
    terrain: {
      size: 400, seed: 4,
      patches: [
        { kind: 'raise' as const, center: [0, 0] as [number, number], radius: 150, amount: 40 },
        { kind: 'flatten' as const, center: [0, 0] as [number, number], radius: 16, falloff: 0.45, overPaths },
      ],
    },
    paths: [{ id: 'trail', points: [[-120, 0], [-60, 0], [-14, 0]] as [number, number][], width: 2, smooth: 80 }],
  });
  const spread = (s: HeightSampler) => {
    const hs = [[-5, -5], [5, -5], [5, 5], [-5, 5], [0, 0]].map(([x, z]) => s.height(x, z));
    return Math.max(...hs) - Math.min(...hs);
  };

  it('a trail ending beside a flatten tilts it, but not a pad levelled over the paths', () => {
    expect(spread(new HeightSampler(mk(false), config.height))).toBeGreaterThan(0.1);
    expect(spread(new HeightSampler(mk(true), config.height))).toBeLessThan(1e-6);
  });
});

describe('path surfaces', () => {
  const mk = (surface?: 'dirt' | 'gravel' | 'paved') => ({
    terrain: { size: 200, seed: 9, patches: [{ kind: 'flatten' as const, center: [0, 0] as [number, number], radius: 200, height: 5, falloff: 0.95 }] },
    paths: [{ id: 'p', points: [[-50, 0], [50, 0]] as [number, number][], width: 6, surface }],
  });

  it('defaults to dirt and reports the surface on hits', () => {
    expect(new HeightSampler(mk(), config.height).nearestPath(0, 1)!.surface).toBe('dirt');
    expect(new HeightSampler(mk('paved'), config.height).nearestPath(0, 1)!.surface).toBe('paved');
  });

  it('wears dirt into the ground but keeps paved roads level', () => {
    const dirt = new HeightSampler(mk('dirt'), config.height);
    const paved = new HeightSampler(mk('paved'), config.height);
    expect(dirt.height(0, 20) - dirt.height(0, 0)).toBeCloseTo(config.height.pathDip.dirt, 2);
    expect(paved.height(0, 20) - paved.height(0, 0)).toBeCloseTo(config.height.pathDip.paved, 2);
  });

  it('paints paved edges crisper than dirt', () => {
    const dirt = new HeightSampler(mk('dirt'), config.height);
    const paved = new HeightSampler(mk('paved'), config.height);
    // Just inside the edge, paved is full; just outside, it is gone while dirt still fades.
    expect(paved.trailWeight(0, 2.8)).toBeGreaterThan(dirt.trailWeight(0, 2.8));
    expect(paved.trailWeight(0, 3.3)).toBeLessThan(dirt.trailWeight(0, 3.3));
  });

  it('validates the surface name', () => {
    const l = structuredClone(level) as unknown as Level;
    l.paths[0].surface = 'cobbles' as never;
    expect(validateLevel(l).some((e) => e.includes('.surface must be one of'))).toBe(true);
  });

  it('keeps a dirt road drawn as a mesh (a look) level, not worn in', () => {
    const drawn = mk('dirt');
    Object.assign(drawn.paths[0], { look: 'stony' });
    const s = new HeightSampler(drawn, config.height);
    expect(s.height(0, 20) - s.height(0, 0)).toBeCloseTo(0, 2);
    expect(s.nearestPath(0, 1)!.drawn).toBe(true);
    expect(new HeightSampler(mk('dirt'), config.height).nearestPath(0, 1)!.drawn).toBe(false);
  });

  it('validates looks (unpaved only) and parking lots (paved only)', () => {
    const errs = (path: Record<string, unknown>) => {
      const l = structuredClone(level) as unknown as Level;
      delete l.paths[0].look;
      Object.assign(l.paths[0], path);
      return validateLevel(l);
    };
    expect(errs({ surface: 'gravel', look: 'stony' })).toEqual([]);
    expect(errs({ surface: 'paved', look: 'stony' }).some((e) => e.includes('.look is for dirt and gravel'))).toBe(true);
    expect(errs({ surface: 'paved', parking: { aisle: 7, stall: [2.75, 5.5] } })).toEqual([]);
    expect(errs({ surface: 'dirt', parking: {} }).some((e) => e.includes('.parking is for paved paths'))).toBe(true);
    expect(errs({ surface: 'paved', parking: { stall: [2.75] } }).some((e) => e.includes('.parking.stall'))).toBe(true);
    expect(errs({ surface: 'paved', parking: { aisle: -1 } }).some((e) => e.includes('.parking.aisle'))).toBe(true);
    expect(errs({ surface: 'paved', lines: 'no' }).some((e) => e.includes('.lines must be true or false'))).toBe(true);
  });
});

describe('colour and presets', () => {
  it('round-trips hex through linear', () => {
    expect(linearToHex(hexToLinear('#F6A55B'))).toBe('#F6A55B');
    expect(lerpHex('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(lerpHex('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
  });

  it('blends presets: endpoints match, azimuth takes the short way', () => {
    const p = presets.presets as unknown as Record<string, ArtPreset>;
    const a = p.goldenHour;
    const b = p.dusk;
    expect(lerpPreset(a, b, 0)).toEqual(a);
    expect(lerpPreset(a, b, 1).sky.horizon).toBe(b.sky.horizon);
    const x = { ...a, sun: { ...a.sun, azimuth: 350 } };
    const y = { ...a, sun: { ...a.sun, azimuth: 10 } };
    expect(lerpPreset(x, y, 0.5).sun.azimuth % 360).toBeCloseTo(0, 6);
  });

  it('has all six presets with the same shape', () => {
    const p = presets.presets as Record<string, unknown>;
    expect(Object.keys(p).sort()).toEqual(['dusk', 'goldenHour', 'midday', 'morning', 'night', 'smokeOrange']);
    const keys = (o: unknown): string[] =>
      o && typeof o === 'object' && !Array.isArray(o)
        ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v).map((s) => `${k}.${s}`)])
        : [];
    const ref = keys(p.goldenHour).sort();
    for (const name of Object.keys(p)) expect(keys(p[name]).sort()).toEqual(ref);
  });

  it('computes a unit sun direction', () => {
    const d = sunDirection(235, 12);
    expect(Math.hypot(...d)).toBeCloseTo(1, 6);
    expect(d[1]).toBeCloseTo(Math.sin((12 * Math.PI) / 180), 6);
  });
});

describe('scatter and LOD', () => {
  const fields = {
    density: () => 0.5,
    species: () => ({ pine: 1, rock: 0 }),
    accept: () => true,
    height: () => 0,
  };
  const area = { x0: 0, z0: 0, size: 100, cell: 5, seed: 1, scaleMin: 1, scaleMax: 1, tintJitter: 0, variants: { pine: 3 } };

  it('is deterministic and independent of chunking', () => {
    const whole = scatterArea(area, fields);
    expect(scatterArea(area, fields)).toEqual(whole);
    const halves = [
      ...scatterArea({ ...area, size: 50 }, fields),
      ...scatterArea({ ...area, x0: 50, size: 50 }, fields),
      ...scatterArea({ ...area, z0: 50, size: 50 }, fields),
      ...scatterArea({ ...area, x0: 50, z0: 50, size: 50 }, fields),
    ];
    const key = (i: { x: number; z: number }) => `${i.x.toFixed(4)},${i.z.toFixed(4)}`;
    expect(new Set(halves.map(key))).toEqual(new Set(whole.map(key)));
    expect(whole.length).toBeGreaterThan(150);
    expect(whole.length).toBeLessThan(250);
  });

  it('picks weighted species', () => {
    expect(pickWeighted({ a: 1, b: 0 }, 0.99)).toBe('a');
    expect(pickWeighted({ a: 0, b: 0 }, 0.5)).toBeNull();
  });

  it('selects LOD bands with overlap only inside the crossfade', () => {
    const b = { lod01: 75, lod12: 200, max: 3000, fade: 16, fade2: 24 };
    expect(lodMask(10, b)).toBe(1);
    expect(lodMask(75, b)).toBe(1 | 2);
    expect(lodMask(120, b)).toBe(2);
    expect(lodMask(200, b)).toBe(2 | 4);
    expect(lodMask(1000, b)).toBe(4);
    expect(lodMask(5000, b)).toBe(0);
    expect(lodMask(150, b, true)).toBe(1);
    expect(lodMask(250, b, true)).toBe(0);
  });

  it('tests the view cone', () => {
    expect(inViewCone(0, -10, 0, -1, Math.cos(0.6))).toBe(true);
    expect(inViewCone(0, 10, 0, -1, Math.cos(0.6))).toBe(false);
  });

  it('widens the view cone with pitch', () => {
    const h = 1.6;
    const v = 1.2;
    expect(viewConeHalf(h, v, 0)).toBeCloseTo(h / 2);
    expect(viewConeHalf(h, v, 0.3)).toBeGreaterThan(h / 2);
    expect(viewConeHalf(h, v, -0.3)).toBeCloseTo(viewConeHalf(h, v, 0.3));
    // Looking up past the top edge: everything around is in view.
    expect(viewConeHalf(h, v, Math.sin(1))).toBe(Math.PI);
  });

  it('tests the shadow footprint', () => {
    // Sun straight overhead: the rect is the ground square around the centre.
    const s: ShadowRect = { cx: 0, cy: 0, cz: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 0, uz: 1, half: 100 };
    expect(inShadowRect(90, 5, -90, s, 0)).toBe(true);
    expect(inShadowRect(105, 0, 0, s, 0)).toBe(false);
    expect(inShadowRect(105, 0, 0, s, 10)).toBe(true);
    // Low sun from +X: r = +Z, u tilted; points far along the sun's line stay inside.
    const k = Math.SQRT1_2;
    const low: ShadowRect = { cx: 0, cy: 0, cz: 0, rx: 0, ry: 0, rz: 1, ux: -k, uy: k, uz: 0, half: 100 };
    expect(inShadowRect(130, 0, 0, low, 0)).toBe(true);
    expect(inShadowRect(0, 0, 130, low, 0)).toBe(false);
  });

  it('point in polygon', () => {
    const sq: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(pointInPolygon(5, 5, sq)).toBe(true);
    expect(pointInPolygon(15, 5, sq)).toBe(false);
  });
});
