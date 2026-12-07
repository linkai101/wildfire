/**
 * The surface of a regular terrain grid between its vertices: what the mesh
 * draws, which on a coarse grid sags below hilltops the HeightSampler gives.
 * Pure: no Three.js.
 */

/**
 * Height at (x, z) of a grid with vertices every `res` metres from (x0, z0),
 * each cell split along its (x0, z0)-(x1, z1) diagonal, as Terrain.ts and the
 * Rapier heightfield split them.
 */
export function gridSurfaceHeight(height: (x: number, z: number) => number, x0: number, z0: number, res: number, x: number, z: number): number {
  const fx = (x - x0) / res;
  const fz = (z - z0) / res;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const u = fx - i;
  const v = fz - j;
  const xa = x0 + i * res;
  const za = z0 + j * res;
  const ha = height(xa, za);
  const he = height(xa + res, za + res);
  if (u >= v) {
    const hb = height(xa + res, za);
    return ha + u * (hb - ha) + v * (he - hb);
  }
  const hd = height(xa, za + res);
  return ha + v * (hd - ha) + u * (he - hd);
}
