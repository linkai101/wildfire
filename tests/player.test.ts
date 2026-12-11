import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { ContextStack, actionsForCode, defaultBindings } from '../src/core/InputContexts';
import { approach, directionFactor, headBob, landingDip, onTerrain, slopeFactor, smoothVelocity, targetVelocity, uphillRampScale } from '../src/player/movement';

const cfg = config.player;

describe('movement', () => {
  it('lets the terrain slope count only on the terrain, not on a deck or the lookout above it', () => {
    const p = config.player;
    expect(onTerrain(10, 10, p)).toBe(true);
    // Feet a little off a coarse heightfield (its triangles sag between samples) still count as on it.
    expect(onTerrain(10.15, 10, p)).toBe(true);
    expect(onTerrain(9.9, 10, p)).toBe(true);
    // The catwalk, 14 m up: level, whatever the hill under it does.
    expect(onTerrain(10 + config.buildings.lookout.deckHeight, 10, p)).toBe(false);
    expect(onTerrain(10 + p.structureClearance + 0.01, 10, p)).toBe(false);
  });

  it('ramps up quicker uphill, never slower, with the grade capped', () => {
    const p = config.player;
    expect(uphillRampScale(0, p)).toBe(1);
    expect(uphillRampScale(-0.4, p)).toBe(1);
    expect(uphillRampScale(0.3, p)).toBeLessThan(1);
    expect(uphillRampScale(0.3, p)).toBeLessThan(uphillRampScale(0.1, p));
    expect(uphillRampScale(5, p)).toBe(uphillRampScale(p.uphillRampMaxGrade, p));
    // A shorter accel time closes more of the gap in one step.
    const slow = smoothVelocity({ x: 0, z: 0 }, { x: 5, z: 0 }, 1 / 60, p);
    const fast = smoothVelocity({ x: 0, z: 0 }, { x: 5, z: 0 }, 1 / 60, p, uphillRampScale(0.3, p));
    expect(fast.x).toBeGreaterThan(slow.x);
  });

  it('walks forward along -Z at yaw 0 at walk speed', () => {
    const v = targetVelocity(0, 1, 0, 0, 0, cfg);
    expect(v.x).toBeCloseTo(0);
    expect(v.z).toBeCloseTo(-cfg.walkSpeed);
  });

  it('strafes right along +X at yaw 0', () => {
    const v = targetVelocity(1, 0, 0, 0, 0, cfg);
    expect(v.x).toBeCloseTo(cfg.walkSpeed * cfg.strafeFactor);
    expect(v.z).toBeCloseTo(0);
  });

  it('turning 90° left faces -X', () => {
    const v = targetVelocity(0, 1, Math.PI / 2, 0, 0, cfg);
    expect(v.x).toBeCloseTo(-cfg.walkSpeed);
    expect(v.z).toBeCloseTo(0);
  });

  it('diagonal input is not faster than straight', () => {
    const d = targetVelocity(1, 1, 0, 0, 0, cfg);
    expect(Math.hypot(d.x, d.z)).toBeLessThanOrEqual(cfg.walkSpeed + 1e-9);
  });

  it('backwards is slower, sprint is faster', () => {
    expect(directionFactor(0, -1, cfg)).toBeCloseTo(cfg.backwardFactor);
    const s = targetVelocity(0, 1, 0, 1, 0, cfg);
    expect(-s.z).toBeCloseTo(cfg.sprintSpeed);
  });

  it('uphill slows, downhill speeds up a little, both clamped', () => {
    expect(slopeFactor(0.3, cfg)).toBeLessThan(1);
    expect(slopeFactor(-0.3, cfg)).toBeGreaterThan(1);
    expect(slopeFactor(10, cfg)).toBe(cfg.minSlopeFactor);
    expect(slopeFactor(-10, cfg)).toBe(cfg.maxSlopeFactor);
    // A steep (60%) climb still keeps more than half the speed.
    expect(slopeFactor(0.6, cfg)).toBeGreaterThan(0.55);
  });

  it('smoothing approaches the target without overshoot, independent of step size', () => {
    let a = { x: 0, z: 0 };
    let b = { x: 0, z: 0 };
    const t = { x: 2, z: 0 };
    for (let i = 0; i < 60; i++) a = smoothVelocity(a, t, 1 / 60, cfg);
    for (let i = 0; i < 30; i++) b = smoothVelocity(b, t, 1 / 30, cfg);
    expect(a.x).toBeLessThanOrEqual(2);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(approach(1, 0)).toBe(1);
  });

  it('landing dip is zero below threshold and capped above', () => {
    expect(landingDip(config.feel.landingMinSpeed - 0.1, config.feel)).toBe(0);
    expect(landingDip(100, config.feel)).toBe(config.feel.landingDipMax);
  });
});

describe('head-bob', () => {
  const f = config.feel;
  const walk = cfg.walkSpeed;
  const range = (speed: number, sprintT: number) => {
    let lo = Infinity, hi = -Infinity, side = 0;
    for (let i = 0; i <= 400; i++) {
      const b = headBob((i / 400) * 2 * Math.PI, speed, sprintT, walk, f);
      lo = Math.min(lo, b.y);
      hi = Math.max(hi, b.y);
      side = Math.max(side, Math.abs(b.x));
    }
    return { v: hi - lo, side };
  };

  it('is lowest as a foot lands and highest mid-step, swaying toward one side per step', () => {
    for (const t of [0, 1]) {
      expect(headBob(0, walk, t, walk, f).y).toBeCloseTo(-f.bobVertical * (1 + (f.bobSprintVertical - 1) * t));
      expect(headBob(Math.PI, walk, t, walk, f).y).toBeCloseTo(headBob(0, walk, t, walk, f).y);
      expect(headBob(Math.PI / 2, walk, t, walk, f).y).toBeGreaterThan(0);
    }
    expect(headBob(Math.PI / 2, walk, 0, walk, f).x).toBeCloseTo(f.bobLateral);
    expect(headBob((3 * Math.PI) / 2, walk, 0, walk, f).x).toBeCloseTo(-f.bobLateral);
    // A slight nod down as the foot lands, up mid-step.
    expect(headBob(0, walk, 0, walk, f).pitch).toBeCloseTo((-f.bobPitchDeg * Math.PI) / 180);
    expect(headBob(Math.PI / 2, walk, 0, walk, f).pitch).toBeGreaterThan(0);
  });

  it('fades out below a walk and is nothing standing still', () => {
    const still = headBob(1.2, 0, 0, walk, f);
    expect(Math.abs(still.y)).toBe(0);
    expect(Math.abs(still.x)).toBe(0);
    expect(Math.abs(still.pitch)).toBe(0);
    expect(range(walk / 2, 0).v).toBeCloseTo(range(walk, 0).v / 2);
  });

  it('does not grow when hurrying: the vertical stays near the walk, the sway narrows', () => {
    const w = range(walk, 0);
    const r = range(cfg.sprintSpeed, 1);
    expect(r.v).toBeLessThanOrEqual(w.v * 1.001);
    expect(r.v).toBeGreaterThan(w.v * 0.8);
    expect(r.side).toBeLessThan(w.side * 0.75);
    // A few centimetres at most, either way: a game camera, not a real head.
    expect(w.v).toBeLessThan(0.05);
  });

  it('steps at a natural cadence: about two steps a second walking, under three hurrying', () => {
    const walkHz = walk / f.strideWalk;
    const runHz = cfg.sprintSpeed / f.strideSprint;
    expect(walkHz).toBeGreaterThan(1.8);
    expect(walkHz).toBeLessThan(2.5);
    expect(runHz).toBeGreaterThan(walkHz);
    expect(runHz).toBeLessThan(3.2);
  });
});

describe('input contexts', () => {
  it('push/pop balance and top', () => {
    const s = new ContextStack();
    expect(s.top).toBe('gameplay');
    const m = s.push('menu');
    expect(s.top).toBe('menu');
    expect(s.allows('moveForward')).toBe(false);
    s.pop(m);
    expect(s.top).toBe('gameplay');
    expect(s.depth).toBe(1);
  });

  it('rejects out-of-order and base pops', () => {
    const s = new ContextStack();
    const a = s.push('menu');
    s.push('cinematic');
    expect(() => s.pop(a)).toThrow();
    const base = { id: 0, context: 'gameplay' as const };
    const t = new ContextStack();
    expect(() => t.pop(base)).toThrow();
  });

  it('moves its generation on every push and pop (presses from before are stale)', () => {
    const s = new ContextStack();
    const g0 = s.generation;
    const t = s.push('instrument');
    expect(s.generation).not.toBe(g0);
    const g1 = s.generation;
    s.pop(t);
    expect(s.generation).not.toBe(g1);
    expect(s.generation).not.toBe(g0);
  });

  it('reverse lookup finds bound actions', () => {
    expect(actionsForCode(defaultBindings, 'KeyW')).toContain('moveForward');
    expect(actionsForCode(defaultBindings, 'Backquote')).toContain('toggleFreeFly');
  });
});
