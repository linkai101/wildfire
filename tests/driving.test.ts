import { describe, expect, it } from 'vitest';
import { nextSpeed, stepDrive, type DriveState, type DriveTuning } from '../src/vehicles/driving';

const t: DriveTuning = { maxSpeed: 16, maxReverse: 4.5, accel: 3.2, brake: 9, coast: 1.2, maxSteer: 0.6, steerAtSpeed: 0.4, steerRate: 1.4, wheelbase: 4.45, gravity: 9.81, roll: 0.4, maxGrade: Math.sin(0.63), hillSpeed: 0.2 };
const dt = 1 / 60;
const at = (speed = 0, steer = 0): DriveState => ({ x: 0, z: 0, yaw: 0, speed, steer });
const run = (s: DriveState, input: { throttle: number; steer: number; grade?: number }, seconds: number) => {
  for (let i = 0; i < seconds / dt; i++) s = stepDrive(s, input, t, dt);
  return s;
};

describe('driving', () => {
  it('speeds up toward top speed and never past it', () => {
    const s = run(at(), { throttle: 1, steer: 0 }, 60);
    expect(s.speed).toBeGreaterThan(t.maxSpeed * 0.95);
    expect(s.speed).toBeLessThanOrEqual(t.maxSpeed);
    // Straight ahead along +Z.
    expect(Math.abs(s.x)).toBeLessThan(1e-9);
    expect(s.z).toBeGreaterThan(100);
  });

  it('brakes before backing up, and backs up no faster than maxReverse', () => {
    expect(nextSpeed(10, { throttle: -1, steer: 0 }, t, 0.1)).toBeCloseTo(10 - t.brake * 0.1);
    const s = run(at(10), { throttle: -1, steer: 0 }, 20);
    expect(s.speed).toBeLessThan(0);
    expect(s.speed).toBeGreaterThanOrEqual(-t.maxReverse);
  });

  it('coasts to a stop, not past it', () => {
    expect(run(at(5), { throttle: 0, steer: 0 }, 10).speed).toBe(0);
    expect(run(at(-3), { throttle: 0, steer: 0 }, 10).speed).toBe(0);
  });

  it('turns left with positive steer, on the bicycle-model radius', () => {
    // Slow, full lock: the wheel angle settles at about maxSteer.
    let s = run(at(2), { throttle: 0.05, steer: 1 }, 1);
    expect(s.steer).toBeGreaterThan(0.5);
    expect(s.yaw).toBeGreaterThan(0);
    // Driving forward (+Z) and turning left goes toward +X.
    s = run(s, { throttle: 0.05, steer: 1 }, 1);
    expect(s.x).toBeGreaterThan(0);
    const rate = (s.speed * Math.tan(s.steer)) / t.wheelbase;
    const next = stepDrive(s, { throttle: 0.05, steer: 1 }, t, dt);
    expect((next.yaw - s.yaw) / dt).toBeCloseTo(rate, 1);
  });

  it('steers less at speed', () => {
    const slow = run(at(1), { throttle: 0, steer: 1 }, 2).steer;
    const fast = run(at(16), { throttle: 1, steer: 1 }, 2).steer;
    expect(fast).toBeLessThan(slow * 0.7);
  });
});

describe('driving on hills', () => {
  const deg = (d: number) => Math.sin((d * Math.PI) / 180);

  it('climbs the steepest hill it takes, slowly, and runs faster on the flat', () => {
    const up = run(at(), { throttle: 1, steer: 0, grade: deg(34) }, 20).speed;
    const flat = run(at(), { throttle: 1, steer: 0 }, 20).speed;
    expect(up).toBeGreaterThan(2);
    expect(up).toBeLessThan(flat * 0.35);
  });

  it('backs down a hill (reverse is downhill) at full reverse speed', () => {
    expect(run(at(), { throttle: -1, steer: 0, grade: deg(25) }, 20).speed).toBeCloseTo(-t.maxReverse, 1);
  });

  it('stays put on gentle ground off the pedals, and rolls back on a steep one', () => {
    expect(run(at(), { throttle: 0, steer: 0, grade: deg(8) }, 5).speed).toBe(0);
    expect(run(at(), { throttle: 0, steer: 0, grade: deg(30) }, 2).speed).toBeLessThan(-0.5);
  });

  it('runs on downhill off the pedals, but not past a little over top speed', () => {
    const s = run(at(5), { throttle: 0, steer: 0, grade: -deg(30) }, 60).speed;
    expect(s).toBeGreaterThan(5);
    expect(s).toBeLessThanOrEqual(t.maxSpeed * 1.1);
  });
});
