import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { firehouseColliders, firehouseLayout, overlapsPlan, type Box, type FirehouseConfig } from '../src/world/props/firehouseLayout';
import { fireEngineLayout } from '../src/vehicles/fireEngineLayout';
import { tankDraftSite, tanksOf } from '../src/vehicles/waterSources';
import { HeightSampler } from '../src/world/HeightSampler';
import { worldSite } from '../src/world/worldDef';
import { worldLevel } from '../src/world/worldDoc';
import { maps, world, worldDoc } from './worldData';

const c = config.buildings.firehouse;
const L = firehouseLayout(c);
const solid = firehouseColliders(L, c.blockHeight);
const engine = config.vehicles.fireEngine;
const player = config.player.capsuleRadius;
/** A box in plan (x, z) from its corners, standing from the floor up. */
const plan = (x0: number, z0: number, x1: number, z1: number, top = 4): Box => ({ min: [Math.min(x0, x1), c.slabTop, Math.min(z0, z1)], max: [Math.max(x0, x1), top, Math.max(z0, z1)] });
/** What stands in a box, below its top (the slab underfoot does not). */
const hits = (b: Box, list = solid) => list.filter((s) => s !== L.slab && s.max[1] > c.slabTop + 0.01 && s.min[1] < b.max[1] && overlapsPlan(s, b));

describe('the fire station', () => {
  it('stands within its footprint', () => {
    for (const s of solid) {
      expect(s.min[0]).toBeGreaterThanOrEqual(-L.halfW - 1e-9);
      expect(s.max[0]).toBeLessThanOrEqual(L.halfW + 1e-9);
      expect(s.min[2]).toBeGreaterThanOrEqual(-L.halfD - 1e-9);
      expect(s.max[2]).toBeLessThanOrEqual(L.halfD + 1e-9);
    }
    // The quarters and the hall side by side, the hose tower in the quarters' back corner.
    expect(L.wing.x1).toBeLessThanOrEqual(L.hall.x0 + 1e-9);
    expect(L.tower.min[0]).toBeGreaterThanOrEqual(L.wing.x0);
    expect(L.tower.max[0]).toBeLessThanOrEqual(L.wing.x1 + 1e-9);
    expect(L.tower.min[2]).toBeGreaterThanOrEqual(L.wing.z0 - 1e-9);
  });

  it("has a floor level with the concrete apron run in under it (the engine's ground)", () => {
    expect(c.slabTop).toBe(config.roads.lift);
    expect(L.slab.max[1]).toBe(c.slabTop);
  });

  it('keeps the engine in its bay, clear of the walls and the lockers, and lets it drive straight out', () => {
    const half = engine.bodyWidth / 2 + 0.3;
    const e = L.engine;
    const parked = plan(e.x - half, e.z - engine.length / 2, e.x + half, e.z + engine.length / 2);
    expect(hits(parked)).toEqual([]);
    // Out through its door and onto the apron.
    const out = plan(e.x - half, e.z, e.x + half, L.halfD + engine.length);
    expect(hits(out)).toEqual([]);
    // The door is wide and high enough for it.
    const door = L.doors[c.engineBay];
    expect(door.open).toBe(true);
    expect(door.width).toBeGreaterThan(engine.bodyWidth + 1.2);
    expect(door.height).toBeGreaterThan(engine.cab.roof + 0.8);
    expect(Math.abs(door.x - e.x)).toBeLessThan(1e-9);
  });

  it('shuts a bay when its door is down', () => {
    const shut: FirehouseConfig = { ...c, bays: c.bays.map((b) => ({ ...b, open: false })) };
    const S = firehouseLayout(shut);
    const e = S.engine, half = engine.bodyWidth / 2;
    expect(hits(plan(e.x - half, e.z, e.x + half, S.halfD + 2), firehouseColliders(S, c.blockHeight)).length).toBeGreaterThan(0);
  });

  it('lets you walk in at the open west bay to the orientation corner, and out the walk-in door to the yard', () => {
    const d = L.doors[0];
    expect(hits(plan(d.x - player, L.halfD + 1, d.x + player, c.board.z + c.board.width / 2 + 0.5, config.player.height))).toEqual([]);
    // The board is on the party wall, in sight of the chairs, which face it.
    const board = L.furniture.find((f) => f.kind === 'board')!;
    expect(board.box.min[0]).toBeCloseTo(L.inner.x0);
    for (const ch of L.furniture.filter((f) => f.kind === 'chair')) {
      expect(ch.facing).toEqual([-1, 0]);
      expect(ch.box.min[2]).toBeGreaterThan(board.box.min[2] - 1);
      expect(ch.box.max[2]).toBeLessThan(board.box.max[2] + 1);
    }
    // The walk-in door: wide enough, and a clear way through it from the yard into the hall.
    const s = L.sideDoor;
    expect(s.width).toBeGreaterThan(2 * player + 0.4);
    expect(s.height).toBeGreaterThan(config.player.height + 0.2);
    expect(hits(plan(L.hall.x1 + 1.5, s.z - player, L.inner.x1 - 1.5, s.z + player, config.player.height))).toEqual([]);
  });

  it('keeps its fittings inside the hall, apart from each other', () => {
    const I = L.inner;
    for (const f of L.furniture) {
      expect(f.box.min[0], f.kind).toBeGreaterThanOrEqual(I.x0 - 1e-9);
      expect(f.box.max[0], f.kind).toBeLessThanOrEqual(I.x1 + 1e-9);
      expect(f.box.min[2], f.kind).toBeGreaterThanOrEqual(I.z0 - 1e-9);
      expect(f.box.max[2], f.kind).toBeLessThanOrEqual(I.z1 + 1e-9);
    }
    for (let i = 0; i < L.furniture.length; i++)
      for (let j = i + 1; j < L.furniture.length; j++) expect(overlapsPlan(L.furniture[i].box, L.furniture[j].box, -1e-6), `${L.furniture[i].kind} ${L.furniture[j].kind}`).toBe(false);
    // The lockers leave a walkway beside the engine.
    const lockers = L.furniture.filter((f) => f.kind === 'locker');
    expect(lockers.length).toBeGreaterThan(5);
    expect(Math.min(...lockers.map((f) => f.box.min[0])) - (L.engine.x + engine.bodyWidth / 2)).toBeGreaterThan(1.2);
  });
});

describe('the fire station in the world', () => {
  const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
  const s = new HeightSampler(worldLevel(worldDoc, site.span), config.height, site.basin);
  const station = worldDoc.props.find((p) => p.type === 'firehouse')!;
  const spot = (id: string) => worldDoc.markers.find((m) => m.id === id)!;

  it('stands on level ground: no step under the hall', () => {
    const hs: number[] = [];
    for (let x = L.hall.x0; x <= L.hall.x1; x += 1) for (let z = -L.halfD; z <= L.halfD; z += 1) hs.push(s.height(station.position[0] + x, station.position[2] + z));
    expect(Math.max(...hs) - Math.min(...hs)).toBeLessThan(0.02);
  });

  it("keeps the engine's home in its bay, nose to the street", () => {
    const m = spot('engine_station');
    expect(m.position[0] - station.position[0]).toBeCloseTo(L.engine.x, 1);
    expect(m.position[2] - station.position[2]).toBeCloseTo(L.engine.z, 1);
    // Markers face -Z at rotation 0 and the model +Z (Vehicles.placeAtSpot): this one faces +Z, the street.
    expect(Math.cos((m.rotationY ?? 0) + Math.PI)).toBeCloseTo(1, 3);
  });

  it('backs the engine up to the drafting tank, its suction in reach of the water', async () => {
    const { dropTankSize } = await import('../src/world/props/training');
    const m = spot('engine_drafting');
    const port = fireEngineLayout(engine).ports.find((p) => p.suction)!;
    const [lx, ly, lz] = port.pos, t = (m.rotationY ?? 0) + Math.PI;
    const x = m.position[0] + lx * Math.cos(t) + lz * Math.sin(t), z = m.position[2] - lx * Math.sin(t) + lz * Math.cos(t);
    const tanks = tanksOf(worldDoc.props, dropTankSize, (a, b) => s.height(a, b));
    expect(tanks).toHaveLength(1);
    const site = tankDraftSite([x, s.height(x, z) + ly, z], tanks, config.vehicles.water);
    expect(site).not.toBeNull();
    // Not so close that the truck stands in the tank.
    const tank = tanks[0];
    expect(Math.abs(m.position[0] - tank.x) - engine.length / 2 - tank.halfW).toBeGreaterThan(0.5);
  });
});
