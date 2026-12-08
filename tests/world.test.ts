import { describe, expect, it } from 'vitest';
import worldData from '../src/data/world.json';
import { config } from '../src/config';
import { HeightSampler } from '../src/world/HeightSampler';
import { inRect, playableRect, rectDistance, type Level } from '../src/world/levelTypes';
import { validateLevel } from '../src/world/levelValidate';
import { Terrain } from '../src/world/Terrain';
import { composeWorld, mapUrl, mergeGround, requestedMap, validateWorld, type WorldDef } from '../src/world/worldDef';
import { playAreaOf, pointInPolygon } from '../src/world/playArea';
import { LakeShape } from '../src/world/lakeShape';
import { townModels } from '../src/world/town/townManifest';

const files = import.meta.glob('../src/data/maps/*.json', { eager: true, import: 'default' }) as Record<string, Level>;
const maps: Record<string, Level> = {};
for (const [p, l] of Object.entries(files)) maps[p.split('/').pop()!.replace('.json', '')] = l;
const world = worldData as unknown as WorldDef;

/** A minimal level for unit tests: `size` metres square around `center`. */
function lvl(center: [number, number], size: number, paths: Level['paths'] = []): Level {
  return {
    version: 1,
    biome: 'b',
    terrain: { seed: 1, size, patches: [], center },
    paths,
    zones: [],
    props: [],
    markers: [],
    triggers: [],
  } as unknown as Level;
}

describe('rect helpers', () => {
  it('playableRect, inRect, rectDistance', () => {
    const r = playableRect(lvl([100, -50], 40));
    expect(r).toEqual({ minX: 80, minZ: -70, maxX: 120, maxZ: -30 });
    expect(inRect(r, 100, -50)).toBe(true);
    expect(inRect(r, 125, -50)).toBe(false);
    expect(inRect(r, 125, -50, 6)).toBe(true);
    expect(rectDistance(r, 100, -50)).toBe(0);
    expect(rectDistance(r, 123, -26)).toBeCloseTo(5);
  });
});

describe('validateWorld', () => {
  const base = { version: 1, maps: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], start: 'a', patches: [], paths: [], zones: [] };
  it('accepts a sound world', () => {
    expect(validateWorld(base, { a: lvl([0, 0], 100), b: lvl([0, 0], 100) })).toEqual([]);
  });
  it('catches a missing file, a bad id, a missing name and a bad start', () => {
    const errs = validateWorld({ ...base, start: 'z', maps: [...base.maps, { id: 'c', name: 'C' }, { id: 'Bad Id', name: '' }] }, { a: lvl([0, 0], 100), b: lvl([0, 0], 100) }).join('\n');
    expect(errs).toMatch(/"c" has no file/);
    expect(errs).toMatch(/lower-case/);
    expect(errs).toMatch(/needs a name/);
    expect(errs).toMatch(/world.start/);
  });
  it('an in-game map pick holds until ?map= changes', () => {
    expect(requestedMap(null, null)).toBe(null);
    expect(requestedMap('town', null)).toBe('town');
    expect(requestedMap(null, { map: 'fire-camp', from: null })).toBe('fire-camp');
    expect(requestedMap('town', { map: 'fire-camp', from: 'town' })).toBe('fire-camp');
    expect(requestedMap('trail', { map: 'fire-camp', from: 'town' })).toBe('trail');
  });

  it('mapUrl sets ?map= and keeps the other parameters', () => {
    expect(mapUrl('http://x/editor?debug=1&map=a', 'b')).toBe('http://x/editor?debug=1&map=b');
    expect(mapUrl('http://x/', 'town')).toBe('http://x/?map=town');
  });
});

describe('the valley floor follows the map', () => {
  it('walls rise only past the map square plus basinMargin, wherever the map is', () => {
    const c = config.height;
    for (const center of [[0, 0], [-900, 400]] as [number, number][]) {
      const s = new HeightSampler(lvl(center, 200), c);
      const edge = 100 + c.basinMargin;
      const inside = s.noiseHeight(center[0] + edge - 5, center[1]);
      const out = s.noiseHeight(center[0] + edge + 400, center[1]);
      expect(out - inside, `${center}`).toBeGreaterThan(c.bowlAmp * 0.2);
    }
  });
});

describe('smoothed path profiles', () => {
  // A road over a sharp 8 m bump in otherwise flat ground (no noise).
  const flat = { ...config.height, hillAmp: 0, detailAmp: 0, bowlAmp: 0, ridgedAmp: 0 };
  const road = (smooth?: number): Level => ({
    ...lvl([0, 0], 400, [{ id: 'r', points: [[-150, 0], [150, 0]], width: 6, surface: 'paved', ...(smooth ? { smooth } : {}) }]),
    terrain: { seed: 1, size: 400, patches: [{ kind: 'raise', center: [0, 0], radius: 30, amount: 8 }], center: [0, 0] },
  } as unknown as Level);
  const maxGrade = (s: HeightSampler) => {
    let g = 0;
    for (let x = -148; x < 148; x += 2) g = Math.max(g, Math.abs(s.height(x + 2, 0) - s.height(x, 0)) / 2);
    return g;
  };

  it('evens out the grade, cutting the rise and keeping the ends on the ground', () => {
    const bumpy = new HeightSampler(road(), flat);
    const smooth = new HeightSampler(road(120), flat);
    expect(maxGrade(smooth)).toBeLessThan(maxGrade(bumpy) * 0.5);
    expect(smooth.height(0, 0)).toBeLessThan(bumpy.height(0, 0) - 3);
    expect(smooth.height(-150, 0)).toBeCloseTo(bumpy.height(-150, 0), 1);
    expect(smooth.height(150, 0)).toBeCloseTo(bumpy.height(150, 0), 1);
    // Off the road the ground is untouched.
    expect(smooth.height(0, 60)).toBeCloseTo(bumpy.height(0, 60), 5);
  });

  it('is rejected when negative', () => {
    const l = road() as unknown as { paths: { smooth?: number }[] };
    l.paths[0].smooth = -1;
    expect(validateLevel(l).join()).toMatch(/smooth/);
  });
});

describe('the maps', () => {
  it('every listed map has a valid file and world.json validates', () => {
    for (const m of world.maps) {
      expect(maps[m.id], m.id).toBeDefined();
      expect(validateLevel(maps[m.id]), m.id).toEqual([]);
    }
    expect(validateWorld(worldData, maps)).toEqual([]);
  });

  it('each map is a whole number of terrain chunks, with a player spawn inside its play area', () => {
    for (const m of world.maps) {
      const l = maps[m.id];
      expect(l.terrain.size % config.world.chunkSize, m.id).toBe(0);
      const spawn = l.markers.find((k) => k.kind === 'playerSpawn');
      expect(spawn, m.id).toBeDefined();
      expect(inRect(playableRect(l), spawn!.position[0], spawn!.position[2]), m.id).toBe(true);
      expect(pointInPolygon(spawn!.position[0], spawn!.position[2], playAreaOf(l)), m.id).toBe(true);
    }
  });

  it('the lake is split: its east shore in the trail map, its west shore in the fire camp, the middle in neither', () => {
    const outline = maps.trail.terrain.lake!.outline;
    const xs = outline.map((p) => p[0]);
    const [west, east] = [Math.min(...xs), Math.max(...xs)];
    const mid = (west + east) / 2;
    const zMid = outline.reduce((a, p) => a + p[1], 0) / outline.length;
    const trail = playAreaOf(maps.trail), camp = playAreaOf(maps['fire-camp']);
    expect(pointInPolygon(east, zMid, trail)).toBe(true);
    expect(pointInPolygon(west, zMid, trail)).toBe(false);
    expect(pointInPolygon(west, zMid, camp)).toBe(true);
    expect(pointInPolygon(east, zMid, camp)).toBe(false);
    expect(pointInPolygon(mid, zMid, trail) || pointInPolygon(mid, zMid, camp)).toBe(false);
  });

  it("no road runs south from the highway to the lake; the fire camp's lake road ends on dry ground by the west shore", () => {
    const ids = [...world.paths, ...world.maps.flatMap((m) => maps[m.id].paths)].map((p) => p.id);
    expect(ids).not.toContain('lane_draft_point');
    const road = maps['fire-camp'].paths.find((p) => p.id === 'lake_road')!;
    expect(road).toBeDefined();
    const lake = new LakeShape(maps.trail.terrain.lake!.outline, config.height.lakeOutlineStep, config.height.lakeShoreReach, config.height.lakeGridCell);
    const end = road.points[road.points.length - 1];
    expect(lake.distance(end[0], end[1])).toBeGreaterThan(0);
    expect(lake.distance(end[0], end[1])).toBeLessThan(60);
    for (const p of road.points) expect(pointInPolygon(p[0], p[1], playAreaOf(maps['fire-camp']))).toBe(true);
  });

  it('the lookout map has no pier, trailhead hut or signs', () => {
    const roles = maps.trail.props.map((p) => String(p.params?.role ?? p.type));
    for (const gone of ['dock', 'hut', 'sign']) expect(roles).not.toContain(gone);
  });
});

describe('composing the world', () => {
  const patch = (id: number) => ({ kind: 'raise', center: [id, 0], radius: 1, amount: 1 }) as unknown as Level['terrain']['patches'][number];
  const a = { ...lvl([0, 0], 100), terrain: { seed: 1, size: 100, center: [0, 0], patches: [patch(1)] } } as unknown as Level;
  const b = {
    ...lvl([300, 0], 100),
    terrain: { seed: 1, size: 100, center: [300, 0], patches: [patch(2)] },
    props: [
      { id: 'in_b', type: 'rock', position: [300, 0, 0], rotationY: 0, scale: 1 },
      { id: 'in_a', type: 'rock', position: [10, 0, 0], rotationY: 0, scale: 1 },
      { id: 'kit_b', type: 'kit', position: [310, 0, 0], rotationY: 0, scale: 1 },
      { id: 'house_b', type: 'model', position: [320, 0, 0], rotationY: 0, scale: 1, params: { model: 'cottage_red' } },
      { id: 'car_b', type: 'model', position: [321, 0, 0], rotationY: 0, scale: 1, params: { model: 'car_sedan' } },
      { id: 'lamp_b', type: 'model', position: [322, 0, 0], rotationY: 0, scale: 1, params: { model: 'streetlight' } },
      { id: 'stop_b', type: 'model', position: [323, 0, 0], rotationY: 0, scale: 1, params: { model: 'sign_stop' } },
      { id: 'woodpile_b', type: 'structure', position: [324, 0, 0], rotationY: 0, scale: 1, params: { role: 'woodpile', detail: true } },
    ],
  } as unknown as Level;
  const w = { version: 1, maps: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], start: 'a', patches: [patch(0)], paths: [], zones: [] } as unknown as WorldDef;

  it('lays the ground in world order: shared patches, then each map in turn', () => {
    const ctx = composeWorld(w, { a, b }, 'b', { basinMargin: 10 });
    const order = mergeGround(b, ctx).terrain.patches.map((p) => p.center[0]);
    expect(order).toEqual([0, 1, 2]);
    expect(mergeGround(a, composeWorld(w, { a, b }, 'a', { basinMargin: 10 })).terrain.patches.map((p) => p.center[0])).toEqual([0, 1, 2]);
  });

  it('the basin covers every map, and scenery leaves out kit models, small details and anything inside the active map', () => {
    const ctx = composeWorld(w, { a, b }, 'a', { basinMargin: 10 });
    expect(ctx.basin).toEqual({ minX: -60, minZ: -60, maxX: 360, maxZ: 60 });
    // Buildings show from afar; cars, street furniture, signs and props marked `detail` do not.
    expect(ctx.props.map((p) => p.id)).toEqual(['in_b', 'house_b']);
  });

  it('scenery stands in the active square outside its play area, not inside it', () => {
    const small = { ...a, terrain: { ...a.terrain, playArea: [[-50, -50], [0, -50], [0, 50], [-50, 50]] } } as unknown as Level;
    const ctx = composeWorld(w, { a: small, b }, 'a', { basinMargin: 10 });
    expect(ctx.props.map((p) => p.id)).toEqual(['in_b', 'in_a', 'house_b']);
  });

  it("the town seen from the other maps is its buildings: no cars or street furniture", () => {
    for (const id of ['trail', 'fire-camp']) {
      const ctx = composeWorld(world, maps, id, { basinMargin: config.height.basinMargin });
      const models = ctx.props.filter((p) => p.type === 'model').map((p) => String(p.params?.model));
      expect(models.length, id).toBeGreaterThan(50);
      for (const m of models) expect(['house', 'store', 'civic'], `${m} in ${id}`).toContain(townModels[m].kind);
    }
  });

  it('terrain chunks and the outer grid line up with every map square', () => {
    const wc = config.world;
    expect(wc.chunkSize % wc.outerRes).toBe(0);
    for (const m of world.maps) {
      const r = playableRect(maps[m.id]);
      const e = Terrain.extentOf(r);
      for (const d of [r.minX - e.minX, e.maxX - r.maxX, r.minZ - e.minZ, e.maxZ - r.maxZ]) {
        expect(d % wc.chunkSize, m.id).toBe(0);
        expect(d, m.id).toBeGreaterThanOrEqual(wc.apron);
      }
    }
  });
});

describe('the lookout tower', () => {
  it('stands on level ground in its own map, and in every map that sees it', async () => {
    const { propTypes, footingsOf } = await import('../src/world/PropRegistry');
    const def = propTypes.lookoutTower;
    for (const id of Object.keys(maps)) {
      const ctx = composeWorld(world, maps, id, { basinMargin: config.height.basinMargin });
      const s = new HeightSampler(mergeGround(maps[id], ctx), config.height, ctx.basin);
      const towers = [...maps[id].props, ...ctx.props].filter((p) => p.type === 'lookoutTower');
      for (const t of towers) {
        const hs = footingsOf(def, t.params ?? {}, [t.position[0], t.position[2]], t.rotationY, t.scale).map(([x, z]) => s.height(x, z));
        expect(Math.max(...hs) - Math.min(...hs), `${t.id} in ${id}`).toBeLessThan(0.05);
      }
    }
  });
});
