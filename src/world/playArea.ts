/**
 * The play area: the ground a map lets the player walk, a closed polygon
 * inside its square (level.terrain.playArea; the whole square when absent).
 * Detail follows it: near terrain, fine tree scatter, colliders and kit
 * dressing reach only a margin past it, and walls stand on its edges.
 *
 * Pure: no Three.js.
 */
import type { Level, Vec2 } from './levelTypes';

export function pointInPolygon(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The level's play area: its playArea polygon, or the corners of its square. */
export function playAreaOf(level: Pick<Level, 'terrain'>): Vec2[] {
  if (level.terrain.playArea && level.terrain.playArea.length >= 3) return level.terrain.playArea;
  const [cx, cz] = level.terrain.center ?? [0, 0];
  const h = level.terrain.size / 2;
  return [[cx - h, cz - h], [cx + h, cz - h], [cx + h, cz + h], [cx - h, cz + h]];
}

/** Twice the signed area (positive when the points run clockwise on a north-up map, x east, z south). */
function signedArea2(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1]);
  return a;
}

/** The nearest point on the polygon's boundary, its distance and the inward normal of that edge. */
export function nearestEdge(poly: Vec2[], x: number, z: number): { px: number; pz: number; d: number; nx: number; nz: number } {
  // Inward is to the right of travel ((-dz, dx) flipped) for one winding, to the left for the other.
  const sign = signedArea2(poly) > 0 ? 1 : -1;
  let best = { px: x, pz: z, d: Infinity, nx: 0, nz: 0 };
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) {
      const len = Math.sqrt(len2);
      best = { px, pz, d, nx: (-dz / len) * sign, nz: (dx / len) * sign };
    }
  }
  return best;
}

/** Distance from a point to the play area: 0 inside, else to its nearest edge. */
export function polygonDistance(poly: Vec2[], x: number, z: number): number {
  return pointInPolygon(x, z, poly) ? 0 : nearestEdge(poly, x, z).d;
}

/**
 * The point itself when it lies at least `inset` inside the polygon, else the
 * nearest boundary point moved `inset` inward (for convex corners exact; at a
 * concave corner it may sit nearer the other edge, which the walls handle).
 */
export function clampToPolygon(poly: Vec2[], x: number, z: number, inset: number): Vec2 {
  const e = nearestEdge(poly, x, z);
  if (pointInPolygon(x, z, poly) && e.d >= inset) return [x, z];
  return [e.px + e.nx * inset, e.pz + e.nz * inset];
}

/** Bounding box of a polygon as [minX, minZ, maxX, maxZ]. */
export function polygonBounds(poly: Vec2[]): [number, number, number, number] {
  return [Math.min(...poly.map((p) => p[0])), Math.min(...poly.map((p) => p[1])), Math.max(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[1]))];
}
