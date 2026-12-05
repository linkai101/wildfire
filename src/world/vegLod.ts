/** Pure LOD band selection for instanced vegetation (no Three.js). */

export interface LodBands {
  /** Boundary between LOD0 and LOD1, LOD1 and LOD2, and the far cull distance. */
  lod01: number;
  lod12: number;
  max: number;
  /** Crossfade width at each boundary (LOD2's boundary uses fade2). */
  fade: number;
  fade2: number;
}

/**
 * Bitmask of LODs an instance at distance d must be drawn in: both sides of a
 * boundary are drawn inside its crossfade band (the shader dithers between them).
 */
export function lodMask(d: number, b: LodBands, singleLod = false): number {
  if (singleLod) return d <= b.lod12 + b.fade / 2 ? 1 : 0;
  let m = 0;
  if (d <= b.lod01 + b.fade / 2) m |= 1;
  if (d >= b.lod01 - b.fade / 2 && d <= b.lod12 + b.fade2 / 2) m |= 2;
  if (d >= b.lod12 - b.fade2 / 2 && d <= b.max + b.fade2 / 2) m |= 4;
  return m;
}

/** True if a point at (dx, dz) from the camera lies within the horizontal view cone (with margin). */
export function inViewCone(dx: number, dz: number, fx: number, fz: number, cosHalf: number): boolean {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return true;
  return (dx * fx + dz * fz) / len >= cosHalf;
}

/**
 * The directional light's shadow frustum seen from the light: a square of
 * half-size `half` centred on (cx, cy, cz), spanned by unit axes r and u
 * (both perpendicular to the light direction).
 */
export interface ShadowRect {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
  half: number;
}

/** True if a point (grown by `margin`) can cast a shadow into the shadow map. */
export function inShadowRect(x: number, y: number, z: number, s: ShadowRect, margin: number): boolean {
  const dx = x - s.cx;
  const dy = y - s.cy;
  const dz = z - s.cz;
  const lim = s.half + margin;
  return Math.abs(dx * s.rx + dy * s.ry + dz * s.rz) <= lim && Math.abs(dx * s.ux + dy * s.uy + dz * s.uz) <= lim;
}

/**
 * Horizontal half-angle (radians) that holds the whole view frustum of a
 * camera pitched so its forward vector has vertical component `fy`. Pitching
 * spreads the frustum's top (or bottom) corners sideways; once a corner
 * points straight up or down every direction is in view (returns PI).
 */
export function viewConeHalf(hfovRad: number, vfovRad: number, fy: number): number {
  const s = Math.min(1, Math.abs(fy));
  const forward = Math.sqrt(1 - s * s) - s * Math.tan(vfovRad / 2);
  if (forward <= 1e-3) return Math.PI;
  return Math.atan2(Math.tan(hfovRad / 2), forward);
}
