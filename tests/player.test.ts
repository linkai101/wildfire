import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { ContextStack, actionsForCode, defaultBindings } from '../src/core/InputContexts';
import { approach, directionFactor, landingDip, onTerrain, slopeFactor, smoothVelocity, targetVelocity, uphillRampScale } from '../src/player/movement';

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

  it('reverse lookup finds bound actions', () => {
    expect(actionsForCode(defaultBindings, 'KeyW')).toContain('moveForward');
    expect(actionsForCode(defaultBindings, 'Backquote')).toContain('toggleFreeFly');
  });
});
