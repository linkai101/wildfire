/**
 * How a wheeled vehicle sits on uneven ground: the height of its origin and
 * its pitch and roll from the ground under its four wheels. Pure: no Three.js.
 *
 * Angles match a Three.js Euler in 'YXZ' order (yaw, then pitch about the
 * vehicle's X, then roll about its Z), for a model facing +Z with +X its left:
 * a positive `pitch` (rotation.x) lowers the nose, a positive `roll`
 * (rotation.z) raises the left (+X) side.
 */

export interface GroundPose {
  /** Height of the model origin (the ground under the vehicle's middle, averaged over the wheels). */
  y: number;
  pitch: number;
  roll: number;
}

/**
 * Pose for a vehicle at (x, z) facing `yaw` (radians; 0 = +Z), with axles at
 * `frontAxle` and `rearAxle` (model z) and wheels `track` apart.
 */
export function groundPose(x: number, z: number, yaw: number, frontAxle: number, rearAxle: number, track: number, heightAt: (x: number, z: number) => number): GroundPose {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  // Model (lx, lz) to world, as a Three.js rotation about +Y.
  const at = (lx: number, lz: number) => heightAt(x + lx * c + lz * s, z - lx * s + lz * c);
  const h = track / 2;
  const fl = at(h, frontAxle), fr = at(-h, frontAxle), rl = at(h, rearAxle), rr = at(-h, rearAxle);
  const front = (fl + fr) / 2, back = (rl + rr) / 2;
  const left = (fl + rl) / 2, right = (fr + rr) / 2;
  const wheelbase = frontAxle - rearAxle;
  // The origin sits between the axles: the ground line under it, from rear to front.
  const t = wheelbase > 0 ? -rearAxle / wheelbase : 0.5;
  return {
    y: back + (front - back) * t,
    pitch: -Math.atan2(front - back, wheelbase),
    roll: Math.atan2(left - right, track),
  };
}
