import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { HoseLay } from '../src/hose/hoseLay';
import { smoothResample } from '../src/hose/smoothPath';
import { nozzleElevation, rampPressure, streamImpact, streamPoints } from '../src/hose/stream';
import { fireEngineLayout } from '../src/vehicles/fireEngineLayout';
import { VehicleState, type VehicleEvents } from '../src/vehicles/VehicleState';
import { CAPABILITIES } from '../src/vehicles/vehicleTypes';

const tuning = { length: 20, spacing: 1, pickUp: 1.2 };

/** Walk the hose end along straight steps from its current spot to (x, z); returns where it ended up. */
function walk(lay: HoseLay, from: [number, number], to: [number, number], step = 0.25): [number, number] {
  let p = from;
  const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    p = lay.follow(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t);
  }
  return p;
}

describe('hose lay', () => {
  it('lays hose along the walked path', () => {
    const lay = new HoseLay([0, 0], tuning);
    const end = walk(lay, [0, 0], [10, 0]);
    expect(end).toEqual([10, 0]);
    expect(lay.usedTo(end)).toBeCloseTo(10, 1);
    expect(lay.points.length).toBeGreaterThan(5);
  });

  it('takes slack back when walking back over it', () => {
    const lay = new HoseLay([0, 0], tuning);
    let p = walk(lay, [0, 0], [10, 0]);
    p = walk(lay, p, [3, 0]);
    expect(lay.usedTo(p)).toBeLessThan(4);
  });

  it('stops the player when the hose runs out, after pulling it taut', () => {
    const lay = new HoseLay([0, 0], tuning);
    // Out along x, then up: the bend gets pulled straight before the end stops.
    let p = walk(lay, [0, 0], [10, 0]);
    p = walk(lay, p, [10, 30]);
    expect(lay.usedTo(p)).toBeLessThanOrEqual(tuning.length + 1e-6);
    expect(Math.hypot(p[0], p[1])).toBeCloseTo(tuning.length, 0);
    // Straight away from the start: no further than the hose reaches.
    const lay2 = new HoseLay([0, 0], tuning);
    const q = walk(lay2, [0, 0], [50, 0]);
    expect(q[0]).toBeCloseTo(20, 5);
  });

  it('removes loops walked over', () => {
    const lay = new HoseLay([0, 0], tuning);
    let p = walk(lay, [0, 0], [8, 0]);
    p = walk(lay, p, [8, 4]);
    p = walk(lay, p, [4, 4]);
    p = walk(lay, p, [4, 0.2]); // back across the line
    expect(lay.usedTo(p)).toBeLessThan(6);
  });
});

describe('water stream', () => {
  const n = config.hose.nozzle;
  const flat = () => 0;
  const level = (deg: number): [number, number, number] => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0];
  const reach = (p: { speed: number }, deg: number) => streamImpact([0, 1.4, 0], level(deg), { speed: p.speed, drag: n.drag, gravity: n.gravity }, flat)!.distance;

  it("straight stream reaches a booster line's 15-24 m at its best angle, fog 4-8 m", () => {
    const best = (p: { speed: number }) => Math.max(...[5, 10, 15, 20, 25, 30, 35, 40].map((d) => reach(p, d)));
    expect(best(n.straight)).toBeGreaterThan(15);
    expect(best(n.straight)).toBeLessThan(24);
    expect(best(n.fog)).toBeGreaterThan(4);
    expect(best(n.fog)).toBeLessThan(8);
  });

  it('lands on the ground it crosses, and at the nozzle when aimed into the ground', () => {
    const hill = (x: number) => (x > 5 ? 3 : 0);
    const hit = streamImpact([0, 1.4, 0], level(10), { speed: 17, drag: n.drag, gravity: n.gravity }, hill)!;
    expect(hit.x).toBeCloseTo(5, 0);
    expect(hit.y).toBeGreaterThan(0);
    const down = streamImpact([0, 1.4, 0], level(-60), { speed: 17, drag: n.drag, gravity: n.gravity }, flat)!;
    expect(down.distance).toBeLessThan(1.5);
  });

  it('pressure builds over the charge time and bleeds faster', () => {
    let p = 0;
    for (let i = 0; i < 60; i++) p = rampPressure(p, 1, 1 / 60, 2, 0.5);
    expect(p).toBeCloseTo(0.5, 2);
    for (let i = 0; i < 61; i++) p = rampPressure(p, 1, 1 / 60, 2, 0.5);
    expect(p).toBe(1);
    for (let i = 0; i < 15; i++) p = rampPressure(p, 0, 1 / 60, 2, 0.5);
    expect(p).toBeCloseTo(0.5, 2);
  });
});

describe('pump', () => {
  const ports = fireEngineLayout(config.vehicles.fireEngine).ports;
  const make = () => {
    const events: (keyof VehicleEvents)[] = [];
    const s = new VehicleState({ id: 'e', ports, tankCapacity: 100, refillRate: 10, primeTime: 2, emit: (t) => events.push(t) });
    s.setCapabilities(CAPABILITIES);
    return { s, events };
  };

  it('flows only through a charged line, from the tank', () => {
    const { s } = make();
    expect(s.chargeLine('reel')).toEqual({ ok: false, reason: 'nothing-to-do' });
    s.connectLine('reel', 'booster');
    expect(s.flow('reel', 5)).toBe(0);
    expect(s.chargeLine('reel').ok).toBe(true);
    expect(s.pumpEngaged).toBe(true);
    expect(s.flow('reel', 5)).toBe(5);
    expect(s.tank).toBe(95);
    expect(s.shutLine('reel').ok).toBe(true);
    expect(s.pumpEngaged).toBe(false);
    expect(s.flow('reel', 5)).toBe(0);
  });

  it('runs dry when the tank is empty', () => {
    const { s } = make();
    s.connectLine('reel', 'booster');
    s.chargeLine('reel');
    expect(s.flow('reel', 150)).toBe(100);
    expect(s.flow('reel', 1)).toBe(0);
  });

  it('drafts only once primed: then it feeds the line and refills the tank', () => {
    const { s, events } = make();
    s.tank = 10;
    expect(s.startPriming()).toEqual({ ok: false, reason: 'nothing-to-do' });
    s.startDraft('intake-rear');
    s.update(1);
    expect(s.tank).toBe(10);
    expect(s.startPriming().ok).toBe(true);
    s.update(1);
    expect(s.prime.kind).toBe('priming');
    expect(s.onSupply).toBe(false);
    s.update(1.01);
    expect(s.prime.kind).toBe('primed');
    expect(s.onSupply).toBe(true);
    const before = s.tank;
    s.update(2);
    expect(s.tank).toBeCloseTo(before + 20);
    s.tank = 30;
    s.connectLine('reel', 'booster');
    s.chargeLine('reel');
    expect(s.flow('reel', 50)).toBe(50);
    expect(s.tank).toBe(30);
    expect(events).toContain('vehicle:prime');
    // Disconnecting the suction loses the prime; the line goes back on the tank.
    s.endSupply();
    expect(s.prime.kind).toBe('none');
    expect(s.pumpEngaged).toBe(true);
    expect(s.flow('reel', 50)).toBe(30);
  });

  it('uncouples everything when the engine is moved', () => {
    const { s } = make();
    s.connectLine('reel', 'booster');
    s.chargeLine('reel');
    s.startDraft('intake-rear');
    s.startPriming();
    s.uncoupleAll();
    expect(s.lines.size).toBe(0);
    expect(s.charged.size).toBe(0);
    expect(s.supply.kind).toBe('tank');
    expect(s.pumpEngaged).toBe(false);
  });
});

describe('smoothResample', () => {
  it('passes through every point and steps no further than asked', () => {
    const pts: [number, number][] = [[0, 0], [3, 0], [3, 4], [7, 4]];
    const out = smoothResample(pts, 0.5);
    for (const [x, z] of pts) expect(out.some(([a, b]) => Math.hypot(a - x, b - z) < 1e-9)).toBe(true);
    for (let i = 1; i < out.length; i++) expect(Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1])).toBeLessThan(0.75);
    expect(out[0]).toEqual([0, 0]);
    expect(out[out.length - 1]).toEqual([7, 4]);
  });

  it('keeps a straight line straight', () => {
    for (const [, z] of smoothResample([[0, 0], [2, 0], [5, 0]], 0.3)) expect(Math.abs(z)).toBeLessThan(1e-9);
  });
});

describe('aiming the stream', () => {
  const phys = { speed: 19, drag: 0.42, gravity: 9.81 };
  const flat = () => 0;
  const tip: [number, number, number] = [0, 1.3, 0];
  const a = config.hose.aim;

  it('follows the view one-to-one, lifted, within its limits', () => {
    expect(nozzleElevation(0, a.lift, a.minElevation, a.maxElevation)).toBeCloseTo(a.lift, 6);
    expect(nozzleElevation(-0.2, a.lift, a.minElevation, a.maxElevation) - nozzleElevation(-0.3, a.lift, a.minElevation, a.maxElevation)).toBeCloseTo(0.1, 6);
    expect(nozzleElevation(1.4, a.lift, a.minElevation, a.maxElevation)).toBe(a.maxElevation);
    expect(nozzleElevation(-1.5, a.lift, a.minElevation, a.maxElevation)).toBe(a.minElevation);
  });

  it('lands farther the higher you look, finely, up to its greatest reach', () => {
    let last = 0;
    for (let pitch = -0.4; pitch <= a.maxElevation - a.lift; pitch += 0.01) {
      const el = nozzleElevation(pitch, a.lift, a.minElevation, a.maxElevation);
      const d = streamImpact(tip, [Math.cos(el), Math.sin(el), 0], phys, flat)!.distance;
      expect(d).toBeGreaterThanOrEqual(last - 1e-6);
      // A hundredth of a radian of view never moves where it lands by more than a metre.
      if (last) expect(d - last).toBeLessThan(1);
      last = d;
    }
    expect(last).toBeGreaterThan(18);
  });

  it('stops at something solid in the way', () => {
    // A wall at x = 6.
    const wall = (x: number, _y: number, _z: number, dx: number) => (x < 6 && x + dx >= 6 ? (6 - x) / dx : null);
    const hit = streamImpact(tip, [1, 0, 0], phys, flat, 0.03, 4, wall)!;
    expect(hit.solid).toBe(true);
    expect(hit.x).toBeCloseTo(6, 5);
    expect(hit.y).toBeGreaterThan(0.5);
  });

  it('samples the path it draws on the same trajectory as the water', () => {
    const pts = streamPoints(tip, [1, 0, 0], phys, 0.5, 5, []);
    expect(pts.length).toBe(18);
    expect(pts.slice(0, 3)).toEqual(tip);
    // Falls and slows.
    expect(pts[16]).toBeLessThan(1.3);
    expect(pts[15]).toBeLessThan(19 * 0.5);
  });
});
