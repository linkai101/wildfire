import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { HeightSampler } from '../src/world/HeightSampler';
import { inRect, playableRect, rectDistance, type Level } from '../src/world/levelTypes';
import { validateLevel } from '../src/world/levelValidate';
import { Terrain } from '../src/world/Terrain';
import { siteArea, validateWorld, worldSite } from '../src/world/worldDef';
import { playAreaOf, pointInPolygon } from '../src/world/playArea';
import { LakeShape } from '../src/world/lakeShape';

import { maps, world, worldDoc } from './worldData';
import { areaOf, joinWorld, splitWorld, validateWorldDoc, worldLevel } from '../src/world/worldDoc';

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
  it('every listed map has a valid level and world.json validates', () => {
    expect(validateWorldDoc(worldDoc)).toEqual([]);
    for (const m of world.maps) {
      expect(maps[m.id], m.id).toBeDefined();
      expect(validateLevel(maps[m.id]), m.id).toEqual([]);
    }
    expect(validateWorld(world, maps)).toEqual([]);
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

describe('the whole world', () => {
  const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
  const whole = worldLevel(worldDoc, site.span);

  it('is one level in world order: shared ground first, then each area in turn', () => {
    expect(whole.terrain.patches).toMatchObject([...world.patches, ...world.maps.flatMap((m) => maps[m.id]!.terrain.patches)]);
    expect(whole.paths.map((p) => p.id)).toEqual([...world.paths, ...world.maps.flatMap((m) => maps[m.id]!.paths)].map((p) => p.id));
    expect(whole.props.length).toBe(world.maps.reduce((n, m) => n + maps[m.id]!.props.length, 0));
    expect(whole.terrain.lake).toEqual(maps.trail!.terrain.lake);
  });

  it('every area has its own spawn, tagged with the area', () => {
    for (const m of world.maps) expect(whole.markers.filter((k) => k.kind === 'playerSpawn' && areaOf(k) === m.id), m.id).toHaveLength(1);
  });

  it('the site holds every square and play area; the span and basin cover them all', () => {
    expect(site.areas.map((a) => a.id)).toEqual(world.maps.map((m) => m.id));
    for (const a of site.areas) {
      expect(a.square).toEqual(playableRect(maps[a.id]!));
      expect(a.playArea).toEqual(playAreaOf(maps[a.id]!));
      for (const [x, z] of [[a.square.minX, a.square.minZ], [a.square.maxX, a.square.maxZ]] as const) expect(inRect(site.span, x, z)).toBe(true);
    }
    expect(site.basin.minX).toBe(site.span.minX - config.height.basinMargin);
    expect(() => siteArea(site, 'nowhere')).toThrow(/trail/);
  });

  it('terrain chunks lie on the world grid and reach past every square by at least the apron', () => {
    const wc = config.world;
    expect(wc.chunkSize % wc.outerRes).toBe(0);
    expect(wc.chunkSize % wc.nearRes).toBe(0);
    const e = Terrain.extentOf(site.areas.map((a) => a.square));
    for (const v of [e.minX, e.maxX, e.minZ, e.maxZ]) expect(Math.abs(v % wc.chunkSize)).toBe(0);
    for (const a of site.areas) {
      const r = a.square;
      for (const d of [r.minX - e.minX, e.maxX - r.maxX, r.minZ - e.minZ, e.maxZ - r.maxZ]) expect(d, a.id).toBeGreaterThanOrEqual(wc.apron);
    }
  });
});

describe('the lookout tower', () => {
  it('stands on level ground in the whole world', async () => {
    const { propTypes, footingsOf } = await import('../src/world/PropRegistry');
    const def = propTypes.lookoutTower;
    const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
    const s = new HeightSampler(worldLevel(worldDoc, site.span), config.height, site.basin);
    const towers = worldDoc.props.filter((p) => p.type === 'lookoutTower');
    expect(towers.length).toBeGreaterThan(0);
    for (const t of towers) {
      const hs = footingsOf(def, t.params ?? {}, [t.position[0], t.position[2]], t.rotationY, t.scale).map(([x, z]) => s.height(x, z));
      expect(Math.max(...hs) - Math.min(...hs), t.id).toBeLessThan(0.05);
    }
  });
});

describe('the world document', () => {
  it('splits into one level per area and joins back to the same document', () => {
    const { world: w, maps: m } = splitWorld(worldDoc);
    expect(Object.keys(m)).toEqual(worldDoc.areas.map((a) => a.id));
    expect(JSON.stringify(joinWorld(w, m))).toBe(JSON.stringify(worldDoc));
  });

  it('keeps world order: shared entities first, then each area in turn', () => {
    const order = ['', ...worldDoc.areas.map((a) => a.id)];
    for (const list of [worldDoc.patches, worldDoc.paths, worldDoc.zones, worldDoc.props, worldDoc.markers]) {
      const ranks = list.map((e) => order.indexOf(e.area ?? ''));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }
  });

  it('refuses areas that disagree on what the world shares, and a second lake', () => {
    expect(() => joinWorld(world, { ...maps, town: { ...maps.town!, biome: 'pineMeadow' } })).toThrow(/biome/);
    expect(() => joinWorld(world, { ...maps, town: { ...maps.town!, terrain: { ...maps.town!.terrain, lake: maps.trail!.terrain.lake } } })).toThrow(/lake/);
  });

  it('reports untagged or wrongly tagged entities', () => {
    const doc = structuredClone(worldDoc);
    delete doc.props[0]!.area;
    doc.markers[0]!.area = 'nowhere';
    const errs = validateWorldDoc(doc).join('\n');
    expect(errs).toMatch(/props\[0\].*needs an area/);
    expect(errs).toMatch(/markers\[0\].*no area "nowhere"/);
    expect(validateWorldDoc({ ...worldDoc, version: 1 }).join()).toMatch(/version must be 2/);
  });
});

describe('the lake, dropped in the drought', () => {
  const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
  const s = new HeightSampler(worldLevel(worldDoc, site.span), config.height, site.basin);
  const lake = s.lake!;
  const c = config.height;
  const prop = (id: string) => worldDoc.props.find((p) => p.id === id)!;
  const path = (id: string) => worldDoc.paths.find((p) => p.id === id)!;

  it('stands lakeDrawdown m under its old line, a dried bed running from the old shore down to it', () => {
    expect(s.highWater! - s.waterLevel!).toBeCloseTo(c.lakeDrawdown, 6);
    expect(s.exposed).toBe(c.lakeExposed);
    // Across the bed, all round: the old shore at the old line, falling to the water at the bed's foot.
    const n = lake.loop.length;
    for (let i = 0; i < n; i += Math.floor(n / 24)) {
      const [ax, az] = lake.loop[i], [bx, bz] = lake.loop[(i + 1) % n];
      const len = Math.hypot(bx - ax, bz - az);
      // Inward normal: whichever side is the water.
      let nx = -(bz - az) / len, nz = (bx - ax) / len;
      if (lake.distance(ax + nx * 2, az + nz * 2) > 0) [nx, nz] = [-nx, -nz];
      const at = (d: number) => s.height(ax + nx * d, az + nz * d);
      expect(at(0), `old shore ${i}`).toBeLessThan(s.highWater! + 0.3);
      expect(at(c.lakeScarpWidth + 1), `under the bank ${i}`).toBeLessThan(s.highWater! - c.lakeScarp * 0.6);
      expect(at(c.lakeExposed * 0.5), `the bed ${i}`).toBeGreaterThan(s.waterLevel!);
      expect(at(c.lakeExposed + 4), `the water ${i}`).toBeLessThan(s.waterLevel!);
      expect(s.lakebed(ax + nx * c.lakeExposed * 0.5, az + nz * c.lakeExposed * 0.5)).toBeCloseTo(1, 3);
      expect(s.shoreDistance(ax + nx * c.lakeExposed, az + nz * c.lakeExposed)).toBeCloseTo(0, 0);
    }
    expect(s.lakebed(lake.center[0], lake.center[1])).toBe(0);
  });

  it('brings the lake road down to a pull-out on the old shore, the old dock running on from it over the bed', () => {
    const pull = path('lake_pullout');
    const [px, pz] = [pull.points[0][0], (pull.points[0][1] + pull.points[1][1]) / 2];
    // Its lake-side edge at the old shore, just above the old line.
    expect(lake.distance(px + pull.width / 2, pz)).toBeGreaterThan(0);
    expect(lake.distance(px + pull.width / 2, pz)).toBeLessThan(6);
    const road = path('lake_road');
    const end = road.points.at(-1)!;
    expect(Math.abs(end[0] - px)).toBeLessThan(pull.width / 2);
    // The dock starts at the pad's lake-side edge, on its line.
    const dock = prop('lake_dock');
    expect(Math.abs(dock.position[0] - (px + pull.width / 2))).toBeLessThan(0.5);
    expect(Math.abs(dock.position[2] - pz)).toBeLessThan(1);
    expect(worldDoc.paths.some((p) => p.id === 'lake_track')).toBe(false);
  });

  it('parks the engine down on the bed where its suction reaches the water', async () => {
    const { draftSite } = await import('../src/vehicles/waterSources');
    const { fireEngineLayout } = await import('../src/vehicles/fireEngineLayout');
    const spot = worldDoc.markers.find((m) => m.id === 'engine_lake')!;
    const port = fireEngineLayout(config.vehicles.fireEngine).ports.find((p) => p.suction)!;
    // Markers face -Z at rotation 0, the model +Z (Vehicles.placeAtSpot).
    const [lx, ly, lz] = port.pos, t = (spot.rotationY ?? 0) + Math.PI;
    const x = spot.position[0] + lx * Math.cos(t) + lz * Math.sin(t), z = spot.position[2] - lx * Math.sin(t) + lz * Math.cos(t);
    const site = draftSite([x, s.height(x, z) + ly, z], { level: s.waterLevel, depthAt: (a, b) => s.waterDepth(a, b) }, config.vehicles.water);
    expect(site).not.toBeNull();
    expect(s.lakebed(spot.position[0], spot.position[2])).toBeGreaterThan(0.5);
  });

  it('leaves the dock high and dry, and stains the gauge up to the old line', () => {
    const dock = prop('lake_dock');
    const len = Number(dock.params!.length);
    const [ox, oz, t] = [dock.position[0], dock.position[2], dock.rotationY];
    expect(Math.abs(lake.distance(ox, oz))).toBeLessThan(4); // on the old shore, at the pull-out's edge
    const ex = ox + Math.sin(t) * len, ez = oz + Math.cos(t) * len;
    expect(s.lakebed(ex, ez)).toBeGreaterThan(0.5);
    expect(s.waterDepth(ex, ez)).toBeLessThan(-0.5);
    // Its piles reach down to the bed all the way out (the deck level with the old shore).
    const deck = s.height(ox, oz) + config.buildings.lakeside.dock.deck;
    for (let d = 0; d <= len; d += 1) expect(deck - Number(dock.params!.pileDepth), `${d} m out`).toBeLessThan(s.height(ox + Math.sin(t) * d, oz + Math.cos(t) * d));
    const g = prop('lake_gauge');
    const base = s.height(g.position[0], g.position[2]);
    expect(Math.abs(base + Number(g.params!.stain) - s.highWater!)).toBeLessThan(0.15);
    expect(s.waterDepth(g.position[0], g.position[2])).toBeLessThan(0);
  });
});
