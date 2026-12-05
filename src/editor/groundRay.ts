/**
 * Where a ray first meets the ground, by marching against the height
 * function and refining by bisection. It uses the same HeightSampler the
 * terrain mesh and colliders use, so there is no mesh raycast. Pure.
 */
export type V3 = [number, number, number];

const REFINE_STEPS = 14;

export function rayGround(height: (x: number, z: number) => number, origin: V3, dir: V3, step: number, range: number): V3 | null {
  const [ox, oy, oz] = origin;
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const dx = dir[0] / len;
  const dy = dir[1] / len;
  const dz = dir[2] / len;
  const above = (t: number) => oy + dy * t - height(ox + dx * t, oz + dz * t);
  if (above(0) <= 0) return [ox, height(ox, oz), oz];
  let lo = 0;
  for (let t = step; t <= range + step; t += step) {
    const tt = Math.min(t, range);
    if (above(tt) <= 0) {
      let hi = tt;
      for (let i = 0; i < REFINE_STEPS; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid) > 0) lo = mid;
        else hi = mid;
      }
      const x = ox + dx * hi;
      const z = oz + dz * hi;
      return [x, height(x, z), z];
    }
    lo = tt;
    if (tt >= range) break;
  }
  return null;
}
