/**
 * Simplified collision shapes in prop-local space (never the render mesh),
 * plus the terrain heightfield built from the HeightSampler. Pure: no Three.js,
 * no Rapier, so both are unit-tested.
 */
import type { HeightSampler } from '../world/HeightSampler';

export type Surface = 'grass' | 'dirt' | 'gravel' | 'paved' | 'rock' | 'wood' | 'water';

export type ColliderShape =
  | { kind: 'box'; center: [number, number, number]; half: [number, number, number]; rotY?: number }
  | { kind: 'cylinder'; center: [number, number, number]; radius: number; halfHeight: number }
  | { kind: 'ball'; center: [number, number, number]; radius: number }
  /** Convex hull of the given points (x,y,z triples). */
  | { kind: 'hull'; points: number[] };

export interface PropCollision {
  shapes: ColliderShape[];
  surface: Surface;
}

export interface HeightfieldData {
  /** Cells along Z (rows) and X (columns). */
  nrows: number;
  ncols: number;
  /** (nrows+1) x (ncols+1) heights, column-major: index = row + col * (nrows + 1). */
  heights: Float32Array;
  /** Total extent along X, height scale, extent along Z. */
  scale: { x: number; y: number; z: number };
}

/**
 * Sample the HeightSampler on a regular grid centred on `center` (place the
 * collider there). Uses the same vertex spacing as the near terrain mesh so
 * mesh and collider agree.
 */
export function buildHeightfield(sampler: Pick<HeightSampler, 'height'>, size: number | [number, number], res: number, center: [number, number] = [0, 0]): HeightfieldData {
  // A square, or [x, z] sizes: rows run along z, columns along x.
  const [sx, sz] = typeof size === 'number' ? [size, size] : size;
  const nx = Math.round(sx / res);
  const nz = Math.round(sz / res);
  const heights = new Float32Array((nz + 1) * (nx + 1));
  for (let col = 0; col <= nx; col++) {
    const x = center[0] - sx / 2 + col * res;
    for (let row = 0; row <= nz; row++) {
      const z = center[1] - sz / 2 + row * res;
      heights[row + col * (nz + 1)] = sampler.height(x, z);
    }
  }
  return { nrows: nz, ncols: nx, heights, scale: { x: sx, y: 1, z: sz } };
}

/** Transform local shapes by a prop's position, Y rotation and uniform scale. */
export function transformShape(s: ColliderShape, pos: [number, number, number], rotY: number, scale: number): ColliderShape {
  const c = Math.cos(rotY);
  const sn = Math.sin(rotY);
  // Three.js rotation about +Y maps (x, z) to (x cos + z sin, -x sin + z cos).
  const tp = (p: [number, number, number]): [number, number, number] => [
    pos[0] + (p[0] * c + p[2] * sn) * scale,
    pos[1] + p[1] * scale,
    pos[2] + (-p[0] * sn + p[2] * c) * scale,
  ];
  switch (s.kind) {
    case 'box':
      return { kind: 'box', center: tp(s.center), half: [s.half[0] * scale, s.half[1] * scale, s.half[2] * scale], rotY: (s.rotY ?? 0) + rotY };
    case 'cylinder':
      return { kind: 'cylinder', center: tp(s.center), radius: s.radius * scale, halfHeight: s.halfHeight * scale };
    case 'ball':
      return { kind: 'ball', center: tp(s.center), radius: s.radius * scale };
    case 'hull': {
      const pts: number[] = [];
      for (let i = 0; i < s.points.length; i += 3) pts.push(...tp([s.points[i], s.points[i + 1], s.points[i + 2]]));
      return { kind: 'hull', points: pts };
    }
  }
}
