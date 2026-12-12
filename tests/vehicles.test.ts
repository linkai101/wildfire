import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { validateLevel } from '../src/world/levelValidate';
import { fireEngineLayout } from '../src/vehicles/fireEngineLayout';
import { groundPose } from '../src/vehicles/groundPose';
import { VehicleState, type VehicleEvents } from '../src/vehicles/VehicleState';
import { draftSite, hydrantsOf, nearestHydrant, tankDraftSite, tanksOf, TANK_WALL_GAP } from '../src/vehicles/waterSources';

import { maps } from './worldData';

const layout = fireEngineLayout(config.vehicles.fireEngine);

describe('vehicle spots', () => {
  it('maps with vehicle spots still validate', () => {
    for (const [id, l] of Object.entries(maps)) expect(validateLevel(l), id).toEqual([]);
  });

  it('the town and the fire camp have spots for the engine', () => {
    const spots = (id: string) => maps[id].markers.filter((m) => m.kind === 'vehicleSpot').map((m) => m.id);
    expect(spots('town')).toContain('engine_station');
    expect(spots('fire-camp')).toEqual(expect.arrayContaining(['engine_landing', 'engine_lake']));
  });
});

function engine() {
  const events: { type: keyof VehicleEvents; payload: unknown }[] = [];
  const s = new VehicleState({ id: 'e', ports: layout.ports, tankCapacity: 1000, refillRate: 50, emit: (type, payload) => events.push({ type, payload }) });
  return { s, events };
}

describe('vehicle state', () => {
  it('refuses everything it does not allow', () => {
    const { s } = engine();
    expect(s.enter('player')).toEqual({ ok: false, reason: 'not-allowed' });
    expect(s.connectLine('discharge-left', 'l1')).toEqual({ ok: false, reason: 'not-allowed' });
    expect(s.connectHydrant('intake-side', 'h1')).toEqual({ ok: false, reason: 'not-allowed' });
    expect(s.startDraft('intake-rear')).toEqual({ ok: false, reason: 'not-allowed' });
  });

  it('drives one at a time', () => {
    const { s, events } = engine();
    s.setCapabilities(['drive']);
    expect(s.enter('player').ok).toBe(true);
    expect(s.enter('npc')).toEqual({ ok: false, reason: 'occupied' });
    expect(s.exit().ok).toBe(true);
    expect(s.exit()).toEqual({ ok: false, reason: 'no-driver' });
    expect(events.map((e) => e.type)).toEqual(['vehicle:entered', 'vehicle:exited']);
  });

  it('couples hose lines to discharges and the reel only, one per port', () => {
    const { s } = engine();
    s.setCapabilities(['hoses']);
    expect(s.connectLine('discharge-left', 'l1').ok).toBe(true);
    expect(s.connectLine('discharge-left', 'l2')).toEqual({ ok: false, reason: 'port-busy' });
    expect(s.connectLine('intake-rear', 'l2')).toEqual({ ok: false, reason: 'wrong-port' });
    expect(s.connectLine('nope', 'l2')).toEqual({ ok: false, reason: 'no-port' });
    expect(s.connectLine('reel', 'booster').ok).toBe(true);
    expect(s.freePorts('discharge').map((p) => p.id)).toEqual(['discharge-right']);
    expect(s.canMove).toBe(false);
    expect(s.disconnectLine('discharge-left').ok).toBe(true);
    expect(s.disconnectLine('reel').ok).toBe(true);
    expect(s.canMove).toBe(true);
  });

  it('drafts only through a suction intake, and takes a hydrant on any intake', () => {
    const { s } = engine();
    s.setCapabilities(['draft', 'hydrant']);
    expect(s.startDraft('intake-side')).toEqual({ ok: false, reason: 'wrong-port' });
    expect(s.startDraft('discharge-left')).toEqual({ ok: false, reason: 'wrong-port' });
    expect(s.startDraft('intake-rear').ok).toBe(true);
    expect(s.supply).toEqual({ kind: 'draft', port: 'intake-rear' });
    // One supply at a time: another intake is busy until this one ends.
    expect(s.connectHydrant('intake-side', 'h1')).toEqual({ ok: false, reason: 'port-busy' });
    expect(s.endSupply().ok).toBe(true);
    expect(s.connectHydrant('intake-side', 'h1').ok).toBe(true);
    expect(s.supply).toEqual({ kind: 'hydrant', port: 'intake-side', hydrant: 'h1' });
  });

  it('pumps from the tank, or straight from a hydrant or draft, which refill the tank', () => {
    const { s } = engine();
    s.setCapabilities(['hydrant']);
    expect(s.pump(300)).toBe(300);
    expect(s.tank).toBe(700);
    expect(s.pump(900)).toBe(700);
    expect(s.tank).toBe(0);
    s.connectHydrant('intake-side', 'h1');
    expect(s.pump(500)).toBe(500);
    expect(s.tank).toBe(0);
    s.update(2);
    expect(s.tank).toBe(100);
    s.update(100);
    expect(s.tank).toBe(1000);
  });

  it('undoes what it no longer allows', () => {
    const { s, events } = engine();
    s.setCapabilities(['drive', 'hoses', 'draft']);
    s.enter('player');
    s.connectLine('discharge-right', 'l1');
    s.startDraft('intake-rear');
    events.length = 0;
    s.setCapabilities([]);
    expect(s.driver).toBeNull();
    expect(s.lines.size).toBe(0);
    expect(s.supply.kind).toBe('tank');
    expect(events.map((e) => e.type).sort()).toEqual(['vehicle:exited', 'vehicle:lineDisconnected', 'vehicle:supplyChanged']);
  });

  it('snapshots and restores', () => {
    const { s } = engine();
    s.setCapabilities(['hoses', 'hydrant']);
    s.connectLine('discharge-left', 'l1');
    s.connectHydrant('intake-rear', 'h9');
    s.pump(250);
    const snap = JSON.parse(JSON.stringify(s.snapshot()));
    const { s: t } = engine();
    t.restore(snap);
    expect(t.snapshot()).toEqual(s.snapshot());
  });
});

describe('water sources', () => {
  const props = [
    { id: 'h1', type: 'model', position: [10, 0, 0], params: { model: 'firehydrant' } },
    { id: 'h2', type: 'model', position: [3, 0, 4], params: { model: 'firehydrant' } },
    { id: 'car', type: 'model', position: [0, 0, 1], params: { model: 'car_sedan' } },
  ];
  it('finds the nearest hydrant in reach', () => {
    const hs = hydrantsOf(props);
    expect(hs.map((h) => h.id)).toEqual(['h1', 'h2']);
    expect(nearestHydrant(hs, 0, 0, 12)?.hydrant.id).toBe('h2');
    expect(nearestHydrant(hs, 0, 0, 12)?.distance).toBeCloseTo(5);
    expect(nearestHydrant(hs, 0, 0, 4)).toBeNull();
  });

  // Water 1 m deep east of x = 4, surface at y = 0.
  const lake = { level: 0, depthAt: (x: number) => (x >= 4 ? 1 : -1) };
  const t = { suctionLength: 6, maxLift: 3, minDepth: 0.5, searchStep: 0.25 };
  it('drafts from the nearest deep-enough water within the suction hose', () => {
    const s = draftSite([0, 1, 0], lake, t);
    expect(s?.x).toBeCloseTo(4);
    expect(s?.distance).toBeCloseTo(4);
    expect(s?.lift).toBe(1);
  });
  it('refuses water out of reach, too far below, or none', () => {
    expect(draftSite([-3, 1, 0], lake, t)).toBeNull();
    expect(draftSite([0, 4, 0], lake, t)).toBeNull();
    expect(draftSite([0, 1, 0], { level: null, depthAt: () => 5 }, t)).toBeNull();
  });
  it('says which water and how high its surface stands', () => {
    expect(draftSite([0, 1, 0], lake, t)).toMatchObject({ source: 'lake', level: 0 });
  });

  // A 4 x 2 m tank centred at (10, 0) on ground at y = 0.5, 0.7 m of water in it.
  const size = () => ({ w: 4, d: 2, water: 0.7 });
  const tankProps = [{ id: 'tank', type: 'dropTank', position: [10, 0, 0], rotationY: 0, params: {} }, ...props];
  const tanks = tanksOf(tankProps, size, () => 0.5);
  it('finds the portable tanks among the props, on the ground', () => {
    expect(tanks).toEqual([{ id: 'tank', x: 10, z: 0, rotY: 0, halfW: 2, halfD: 1, ground: 0.5, water: 0.7 }]);
  });
  it('drafts from a tank: the nearest point of its water, inside its walls', () => {
    const s = tankDraftSite([5, 1, 0], tanks, t)!;
    expect(s.source).toBe('tank');
    expect(s.x).toBeCloseTo(8 + TANK_WALL_GAP);
    expect(s.z).toBeCloseTo(0);
    expect(s.distance).toBeCloseTo(3 + TANK_WALL_GAP);
    expect(s.level).toBeCloseTo(1.2);
    expect(s.lift).toBeCloseTo(-0.2);
    // From beside a long side, straight across to it.
    const side = tankDraftSite([10.5, 1, 4], tanks, t)!;
    expect(side.x).toBeCloseTo(10.5);
    expect(side.z).toBeCloseTo(1 - TANK_WALL_GAP);
  });
  it('refuses a tank out of reach, too far below, or too shallow', () => {
    expect(tankDraftSite([0, 1, 0], tanks, t)).toBeNull();
    expect(tankDraftSite([5, 5, 0], tanks, t)).toBeNull();
    expect(tankDraftSite([5, 1, 0], tanksOf(tankProps, () => ({ w: 4, d: 2, water: 0.3 }), () => 0.5), t)).toBeNull();
  });
  it('turns with the tank', () => {
    // Turned a quarter: its long side runs along z.
    const turned = tanksOf([{ ...tankProps[0], rotationY: Math.PI / 2 }], size, () => 0);
    const s = tankDraftSite([10, 1, 6], turned, t)!;
    expect(s.z).toBeCloseTo(2 - TANK_WALL_GAP);
    expect(s.x).toBeCloseTo(10);
  });
});

describe('ground pose', () => {
  const c = config.vehicles.fireEngine;
  const pose = (yaw: number, h: (x: number, z: number) => number) => groundPose(0, 0, yaw, c.frontAxle, c.rearAxle, c.track, h);
  it('sits level on flat ground', () => {
    const p = pose(0.7, () => 5);
    expect(p.y).toBeCloseTo(5);
    expect(p.pitch).toBeCloseTo(0);
    expect(p.roll).toBeCloseTo(0);
  });
  it('raises the nose uphill (negative pitch) and the high side (roll)', () => {
    // Ground rising toward +Z at 10%: facing +Z (yaw 0) is uphill.
    const up = pose(0, (_x, z) => z * 0.1);
    expect(up.pitch).toBeCloseTo(-Math.atan(0.1));
    expect(up.y).toBeCloseTo(0);
    // Facing +X (yaw pi/2) the left side (+X model) points to -Z: the right side is higher.
    const side = pose(Math.PI / 2, (_x, z) => z * 0.1);
    expect(side.pitch).toBeCloseTo(0);
    expect(side.roll).toBeCloseTo(-Math.atan(0.1));
  });
});

describe('fire engine layout', () => {
  it('has unique ports, a suction intake, and the door outside the cab', () => {
    const ids = layout.ports.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(layout.ports.some((p) => p.kind === 'intake' && p.suction)).toBe(true);
    expect(layout.driverDoor[0]).toBeGreaterThan(c().cabWidth / 2);
    expect(layout.wheelbase).toBeCloseTo(c().frontAxle - c().rearAxle);
    for (const p of layout.ports) expect(Math.hypot(...p.dir)).toBeCloseTo(1);
  });
  it('keeps its wheels under the body and within its length', () => {
    for (const w of layout.wheels) {
      expect(w.pos[2] - c().wheelRadius).toBeGreaterThan(layout.rear);
      expect(w.pos[2] + c().wheelRadius).toBeLessThan(layout.front);
      expect(Math.abs(w.pos[0]) + (c().tyreWidth * w.widthScale) / 2).toBeLessThan(c().bodyWidth / 2 + 0.1);
    }
  });
});

function c() {
  return config.vehicles.fireEngine;
}
