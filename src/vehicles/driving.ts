/**
 * Driving the fire engine: a simple bicycle model. Pure: no Three.js.
 *
 * Throttle (W) speeds it up toward `maxSpeed`, easing off as it gets there;
 * held against the way it is rolling, it brakes, then backs up to
 * `maxReverse`. With no pedal it coasts down. The steered front wheels turn
 * at `steerRate` toward the wheel input, less at speed (`steerAtSpeed`), and
 * the truck turns about its rear axle: yaw rate = speed * tan(steer) / wheelbase.
 *
 * Hills: climbing, its top speed falls toward `hillSpeed` of `maxSpeed` at the
 * steepest grade it can take (`maxGrade`, the sine of the slope), so it crawls
 * up in low gear. Off the pedals, `roll` of gravity along the slope pulls it
 * (against `coast`): it runs on downhill and rolls back on a steep climb; on
 * gentle ground it stays put. (Parked, it does not move: the driver sets the
 * parking brake on getting out.)
 */

export interface DriveTuning {
  /** Top speed forward and in reverse (m/s). */
  maxSpeed: number;
  maxReverse: number;
  /** Throttle acceleration from rest (m/s²), braking (m/s²) and coasting drag (m/s²). */
  accel: number;
  brake: number;
  coast: number;
  /** Most the front wheels turn (radians), the share of that left at top speed, and how fast they turn (radians/s). */
  maxSteer: number;
  steerAtSpeed: number;
  steerRate: number;
  /** Front to rear axle (m). */
  wheelbase: number;
  /** Gravity (m/s²), the share of it felt along the slope off the pedals, the steepest grade it climbs (sine), and the share of top speed left climbing that. */
  gravity: number;
  roll: number;
  maxGrade: number;
  hillSpeed: number;
}

export interface DriveInput {
  /** -1 (back / brake) .. 1 (forward). */
  throttle: number;
  /** -1 (right) .. 1 (left). */
  steer: number;
  /** Sine of the slope along the heading: positive with the nose up (0 on the flat). */
  grade?: number;
}

export interface DriveState {
  x: number;
  z: number;
  /** Heading (radians, 0 = +Z, positive turns toward +X). */
  yaw: number;
  /** Signed speed along the heading (m/s). */
  speed: number;
  /** Front wheel angle (radians, positive to the left). */
  steer: number;
}

const toward = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** Speed after one step of pedals (and the hill, `input.grade`). */
export function nextSpeed(speed: number, input: DriveInput, t: DriveTuning, dt: number): number {
  const th = Math.max(-1, Math.min(1, input.throttle));
  const grade = input.grade ?? 0;
  if (th === 0) {
    // Off the pedals: the slope's pull against rolling resistance.
    const pull = -t.gravity * grade * t.roll;
    const cap = t.maxSpeed * 1.1;
    if (speed === 0 && Math.abs(pull) <= t.coast) return 0;
    const dir = speed !== 0 ? Math.sign(speed) : Math.sign(pull);
    const v = speed + (pull - dir * t.coast) * dt;
    // Coasting to a stop where the slope cannot keep it rolling.
    if (Math.sign(v) !== dir && Math.abs(pull) <= t.coast) return 0;
    return Math.max(-cap, Math.min(cap, v));
  }
  const dir = Math.sign(th);
  // Pressing against the way it rolls: brake first.
  if (speed * dir < -0.05) return toward(speed, 0, t.brake * Math.abs(th) * dt);
  // Climbing (the way it is driven): top speed falls toward hillSpeed at the steepest grade.
  const climb = Math.max(0, Math.min(1, (grade * dir) / t.maxGrade));
  const top = (dir > 0 ? t.maxSpeed : t.maxReverse) * (1 - (1 - t.hillSpeed) * climb);
  const along = Math.abs(speed);
  if (along > top) return dir * Math.max(top, along - t.brake * 0.5 * dt);
  const a = t.accel * Math.abs(th) * Math.max(0, 1 - along / top);
  return dir * Math.min(top, along + a * dt);
}

/** One fixed step: pedals, steering, then the move. Returns the new state (the input state is untouched). */
export function stepDrive(s: DriveState, input: DriveInput, t: DriveTuning, dt: number): DriveState {
  const speed = nextSpeed(s.speed, input, t, dt);
  const fast = Math.min(1, Math.abs(speed) / t.maxSpeed);
  const limit = t.maxSteer * (1 - (1 - t.steerAtSpeed) * fast);
  const want = Math.max(-1, Math.min(1, input.steer)) * limit;
  const steer = toward(s.steer, want, t.steerRate * dt);
  const yaw = s.yaw + ((speed * Math.tan(steer)) / t.wheelbase) * dt;
  // Move along the mean heading over the step.
  const h = (s.yaw + yaw) / 2;
  return { x: s.x + Math.sin(h) * speed * dt, z: s.z + Math.cos(h) * speed * dt, yaw, speed, steer };
}
