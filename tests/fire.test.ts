import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { FireDirector, type FireEvents } from '../src/fire/FireDirector';
import { FireField, type FireFieldOptions } from '../src/fire/FireField';
import { shapeArea, shapeCentroid, shapeDistance } from '../src/fire/fireShape';
import { validateFireScene, windVector, type FireArea, type FireScene } from '../src/fire/fireTypes';
import scenes from '../src/data/fire-scenes.json';

const opts: FireFieldOptions = {
  cell: 2,
  edgeNoise: 0,
  edgeNoiseScale: 0.07,
  fringe: 6,
  patchScale: 0.06,
  defaultIntensity: 0.7,
  char: { burning: 0.85, smouldering: 1, burned: 1, scorched: 0.3 },
  smoulderHeat: 0.24,
  outHeat: 0.04,
  transitionJitter: 0,
  steamSeconds: 6,
  seed: 1,
};
const rect = { minX: -100, minZ: -100, maxX: 100, maxZ: 100 };
const circle = (id: string, x: number, z: number, r: number, extra: Partial<FireArea> = {}): FireArea => ({ id, shape: { kind: 'circle', center: [x, z], radius: r }, state: 'burning', ...extra });

describe('fire shapes', () => {
  it('signed distance is negative inside, positive outside', () => {
    const sq = { kind: 'polygon' as const, points: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][] };
    expect(shapeDistance(sq, 5, 5)).toBeCloseTo(-5);
    expect(shapeDistance(sq, 15, 5)).toBeCloseTo(5);
    expect(shapeDistance({ kind: 'circle', center: [0, 0], radius: 3 }, 0, 5)).toBeCloseTo(2);
    expect(shapeCentroid(sq)).toEqual([5, 5]);
    expect(shapeArea(sq)).toBeCloseTo(100);
  });

  it('wind vector points where the wind blows', () => {
    const [x, z] = windVector({ direction: 90, speed: 1 });
    expect(x).toBeCloseTo(1);
    expect(z).toBeCloseTo(0);
    expect(windVector({ direction: 0, speed: 1 })[1]).toBeCloseTo(-1); // north is -z
  });
});

describe('fire scene validation', () => {
  it('accepts every shipped scene', () => {
    for (const s of scenes.scenes as FireScene[]) expect(validateFireScene(s), s.id).toEqual([]);
  });

  it('reports bad data', () => {
    const bad = validateFireScene({ id: 'x', haze: 2, areas: [{ id: 'a', shape: { kind: 'circle', center: [0, 0], radius: -1 }, state: 'melting' as never, intensity: 3 }, circle('a', 0, 0, 1)] });
    expect(bad.some((p) => p.includes('radius'))).toBe(true);
    expect(bad.some((p) => p.includes('state'))).toBe(true);
    expect(bad.some((p) => p.includes('intensity'))).toBe(true);
    expect(bad.some((p) => p.includes('duplicate'))).toBe(true);
    expect(bad.some((p) => p.includes('haze'))).toBe(true);
    expect(validateFireScene({ id: 'y', areas: [circle('a', 0, 0, 1, { flameScale: 0 })] }).some((p) => p.includes('flameScale'))).toBe(true);
  });
});

describe('FireField', () => {
  it("gives each cell its area's flame scale (1 where none is set)", () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('a', -50, 0, 10, { flameScale: 2.5 }), circle('b', 50, 0, 10)]);
    expect(f.flameScaleOf(f.index(-50, 0))).toBe(2.5);
    expect(f.flameScaleOf(f.index(50, 0))).toBe(1);
    expect(f.flameScaleOf(f.index(0, 80))).toBe(1);
  });

  it('rasterises states: burning is hot and charred, burned is cold and black, scorched is singed', () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('a', -50, 0, 10), circle('b', 0, 0, 10, { state: 'burned' }), circle('c', 50, 0, 10, { state: 'scorched' }), circle('d', 0, 50, 10, { state: 'smouldering' })]);
    expect(f.heatAt(-50, 0)).toBeGreaterThan(0.3);
    expect(f.burnAt(-50, 0)).toBeCloseTo(0.85);
    expect(f.heatAt(0, 0)).toBe(0);
    expect(f.burnAt(0, 0)).toBe(1);
    expect(f.heatAt(50, 0)).toBe(0);
    expect(f.burnAt(50, 0)).toBeCloseTo(0.3);
    expect(f.heatAt(0, 50)).toBeGreaterThan(0);
    expect(f.heatAt(0, 50)).toBeLessThan(0.25);
    // Nothing far away; a scorch ring just outside.
    expect(f.burnAt(-80, -80)).toBe(0);
    expect(f.heatAt(-50, 13)).toBe(0);
    expect(f.burnAt(-50, 13)).toBeGreaterThan(0);
    expect(f.areaAt(-50, 0)).toBe('a');
  });

  it('is deterministic', () => {
    const a = new FireField(rect, { ...opts, edgeNoise: 4 });
    const b = new FireField(rect, { ...opts, edgeNoise: 4 });
    const areas = [circle('a', 0, 0, 30, { coverage: 0.6 })];
    a.setAreas(areas);
    b.setAreas(areas);
    expect(Array.from(a.heat)).toEqual(Array.from(b.heat));
    expect(Array.from(a.burn)).toEqual(Array.from(b.burn));
  });

  it('patchy coverage leaves unlit, burned-through patches', () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('a', 0, 0, 60, { coverage: 0.4, intensity: 1 })]);
    let hot = 0, cool = 0;
    for (let k = 0; k < f.heat.length; k++) {
      if (f.owner[k] < 0 || f.burn[k] < 0.84) continue;
      if (f.heat[k] > 0.5) hot++;
      else cool++;
    }
    expect(hot).toBeGreaterThan(50);
    expect(cool).toBeGreaterThan(50);
  });

  it('eases in over a transition and sweeps out from spreadFrom', () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('a', 0, 0, 40, { spreadFrom: [-40, 0] })], { transition: 10, changed: new Set(['a']) });
    expect(f.heatAt(-38, 0)).toBe(0);
    expect(f.busy).toBe(true);
    for (let i = 0; i < 30; i++) f.update(0.1); // 3 s
    expect(f.heatAt(-38, 0)).toBeGreaterThan(0.3);
    expect(f.heatAt(38, 0)).toBe(0);
    for (let i = 0; i < 80; i++) f.update(0.1);
    expect(f.heatAt(38, 0)).toBeGreaterThan(0.3);
    expect(f.busy).toBe(false);
  });

  it('puts out extinguishable fire only, then reports the area out', () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('spot', 0, 0, 3, { extinguishable: true }), circle('big', 50, 0, 10)]);
    expect(f.canSuppress(0, 0)).toBe(true);
    expect(f.canSuppress(50, 0)).toBe(false);
    const blocked = f.extinguish(50, 0, 4, 1);
    expect(blocked.affected).toBe(0);
    expect(blocked.blocked).toBeGreaterThan(0);
    expect(f.heatAt(50, 0)).toBeGreaterThan(0.3);
    const first = f.extinguish(0, 0, 6, 0.5);
    expect(first.affected).toBeGreaterThan(0);
    expect(first.areasOut).toEqual([]);
    expect(f.heatAt(0, 0)).toBeLessThan(0.4);
    const second = f.extinguish(0, 0, 6, 2);
    expect(second.areasOut).toEqual(['spot']);
    expect(f.heatAt(0, 0)).toBe(0);
    expect(f.burnAt(0, 0)).toBeGreaterThan(0.5); // the scar stays
    expect(f.steam[f.index(0, 0)]).toBeGreaterThan(0);
    // Reported once.
    expect(f.extinguish(0, 0, 6, 2).areasOut).toEqual([]);
  });

  it('resistance makes fire harder to put out', () => {
    const easy = new FireField(rect, opts);
    const hard = new FireField(rect, opts);
    easy.setAreas([circle('a', 0, 0, 4, { extinguishable: true })]);
    hard.setAreas([circle('a', 0, 0, 4, { extinguishable: true, resistance: 4 })]);
    easy.extinguish(0, 0, 6, 0.4);
    hard.extinguish(0, 0, 6, 0.4);
    expect(hard.heatAt(0, 0)).toBeGreaterThan(easy.heatAt(0, 0));
  });

  it('finds the nearest fire and sums area stats', () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('a', 30, 0, 5, { extinguishable: true })]);
    const hit = f.nearestFire(0, 0, 40)!;
    expect(hit.area).toBe('a');
    expect(hit.suppressible).toBe(true);
    expect(hit.distance).toBeGreaterThan(22);
    expect(hit.distance).toBeLessThan(28);
    expect(f.nearestFire(0, 0, 10)).toBeNull();
    const [s] = f.areaStats();
    expect(s.id).toBe('a');
    expect(s.x).toBeCloseTo(30, 0);
    expect(s.heat).toBeGreaterThan(0);
  });
});

describe('FireDirector', () => {
  const make = () => {
    const events: { type: keyof FireEvents; payload: unknown }[] = [];
    const d = new FireDirector(
      {
        nearRect: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 },
        worldRect: { minX: -1000, minZ: -1000, maxX: 1000, maxZ: 1000 },
        margin: 20,
        farCell: 12,
        field: opts,
        defaultWind: config.fire.wind,
        defaultTransition: 0,
      },
      (type, payload) => events.push({ type, payload }),
    );
    return { d, events };
  };

  it('loads scenes, changes state and clears', () => {
    const { d, events } = make();
    d.loadScene({ id: 's', haze: 0.3, wind: { direction: 90, speed: 6 }, areas: [circle('a', 0, 0, 10)], columns: [{ id: 'c', position: [500, 500] }] });
    expect(d.heatAt(0, 0)).toBeGreaterThan(0);
    expect(d.haze).toBe(0.3);
    expect(d.wind.speed).toBe(6);
    expect(d.columns.length).toBe(1);
    d.setState('a', 'burned');
    expect(d.heatAt(0, 0)).toBe(0);
    expect(d.burnAt(0, 0)).toBe(1);
    d.clear();
    expect(d.burnAt(0, 0)).toBe(0);
    expect(events.map((e) => e.type)).toEqual(['fire:scene', 'fire:area', 'fire:scene']);
  });

  it('draws fires off the map on the coarse grid only', () => {
    const { d } = make();
    d.loadScene({ id: 's', areas: [circle('far', 600, 0, 40)] });
    expect(d.near.heatAt(90, 0)).toBe(0);
    expect(d.far.heatAt(600, 0)).toBeGreaterThan(0);
    expect(d.heatAt(600, 0)).toBeGreaterThan(0);
    expect(d.isNear(d.area('far')!)).toBe(false);
  });

  it('spot fires can be put out and send fire:out', () => {
    const { d, events } = make();
    const id = d.addSpotFire(10, 10, { radius: 2, transition: 0 });
    expect(d.canSuppress(10, 10)).toBe(true);
    for (let i = 0; i < 10 && d.heatAt(10, 10) > 0; i++) d.extinguish(10, 10, 4, 0.5);
    expect(d.heatAt(10, 10)).toBe(0);
    expect(d.area(id)!.state).toBe('burned');
    expect(events.some((e) => e.type === 'fire:out' && (e.payload as { id: string }).id === id)).toBe(true);
    expect(events.some((e) => e.type === 'fire:suppressed')).toBe(true);
  });

  it('holding suppression on a spot fire puts it out (its ragged edge included)', () => {
    // The game's own spot fire and debug tool settings: the edge noise carries cells past the radius.
    const f = config.fire;
    const d = new FireDirector({
      nearRect: { minX: -100, minZ: -100, maxX: 100, maxZ: 100 },
      worldRect: { minX: -1000, minZ: -1000, maxX: 1000, maxZ: 1000 },
      margin: f.margin,
      farCell: f.farCell,
      field: { ...f, seed: 1987 },
      defaultWind: f.wind,
      defaultTransition: 0,
    });
    for (const [x, z] of [[10, 10], [-33, 41], [57, -12]]) {
      const id = d.addSpotFire(x, z, { radius: f.debug.spotRadius, intensity: f.debug.spotIntensity, transition: 0 });
      for (let s = 0; s < 60 * 6 && d.area(id)!.state === 'burning'; s++) d.extinguish(x, z, f.debug.suppressRadius, f.debug.suppressRate / 60);
      expect(d.area(id)!.state, `${x},${z}`).toBe('burned');
      expect(d.nearestFire(x, z, 10)).toBeNull();
    }
  });

  it('a cell whose centre is just outside the radius is still reached', () => {
    const f = new FireField(rect, opts);
    f.setAreas([circle('a', 1, 1, 4.6, { extinguishable: true })]); // cell centres at odd metres
    const k = f.index(1, 5); // centre (1, 5): 4 m out
    expect(f.heat[k]).toBeGreaterThan(0);
    f.extinguish(1, 1, 3, 10); // the cell's centre is 4 m out; its near edge is within 3
    expect(f.heat[k]).toBe(0);
  });

  it('putOut ends a whole extinguishable area at once, and only those', () => {
    const { d, events } = make();
    d.loadScene({ id: 's', areas: [circle('spot', 0, 0, 4, { extinguishable: true }), circle('big', 50, 0, 10)] });
    expect(d.nearestSuppressible(8, 0, 10)).toBe('spot');
    expect(d.nearestSuppressible(50, 0, 3)).toBeNull(); // the big fire cannot be put out
    d.putOut('spot');
    expect(d.area('spot')!.state).toBe('burned');
    expect(d.nearestFire(0, 0, 8)).toBeNull();
    expect(d.nearestSuppressible(8, 0, 10)).toBeNull();
    expect(events.some((e) => e.type === 'fire:out')).toBe(true);
    d.putOut('big');
    expect(d.heatAt(50, 0)).toBeGreaterThan(0);
  });

  it('relighting an area clears its suppression', () => {
    const { d } = make();
    d.addSpotFire(0, 0, { id: 'x', radius: 3, transition: 0 });
    d.extinguish(0, 0, 5, 5);
    expect(d.heatAt(0, 0)).toBe(0);
    d.setState('x', 'burning', { transition: 0 });
    expect(d.heatAt(0, 0)).toBeGreaterThan(0);
  });
});
