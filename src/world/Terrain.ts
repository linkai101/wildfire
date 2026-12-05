/**
 * Terrain meshes built from the HeightSampler: 100 m chunks with two LODs
 * (near/far vertex spacing) and skirts to hide cracks, plus one coarse outer
 * landscape mesh that carries the valley walls toward the ridgelines.
 * Vertex-coloured by WorldFields.groundColor.
 */
import { BufferAttribute, BufferGeometry, Group, LOD, Mesh, type Material } from 'three';
import { config } from '../config';
import type { RGB } from '../art/color';
import type { WorldFields } from './fields';

interface GridSpec {
  x0: number;
  z0: number;
  cellsX: number;
  cellsZ: number;
  res: number;
  skirt: number;
  /** Skip cells whose centre is inside this half-size square (outer mesh hole). */
  holeHalf?: number;
  /** 0..1: paint forest canopy colour (far LODs and outer landscape). */
  canopy?: number;
}

export function buildTerrainGrid(f: WorldFields, s: GridSpec): BufferGeometry {
  const nx = s.cellsX + 1;
  const nz = s.cellsZ + 1;
  // Heights with a one-vertex border so normals are continuous across chunks.
  const bx = nx + 2;
  const bz = nz + 2;
  const hs = new Float32Array(bx * bz);
  for (let j = 0; j < bz; j++) {
    for (let i = 0; i < bx; i++) {
      hs[j * bx + i] = f.sampler.height(s.x0 + (i - 1) * s.res, s.z0 + (j - 1) * s.res);
    }
  }
  const H = (i: number, j: number) => hs[(j + 1) * bx + (i + 1)];

  const vCount = nx * nz;
  const ringCount = s.skirt > 0 ? 2 * (nx + nz) - 4 : 0;
  const pos = new Float32Array((vCount + ringCount) * 3);
  const nor = new Float32Array((vCount + ringCount) * 3);
  const col = new Float32Array((vCount + ringCount) * 3);
  const c: RGB = [0, 0, 0];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = s.x0 + i * s.res;
      const z = s.z0 + j * s.res;
      const h = H(i, j);
      const ddx = H(i - 1, j) - H(i + 1, j);
      const ddz = H(i, j - 1) - H(i, j + 1);
      const ny = 2 * s.res;
      const len = Math.hypot(ddx, ny, ddz);
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      nor[k * 3] = ddx / len;
      nor[k * 3 + 1] = ny / len;
      nor[k * 3 + 2] = ddz / len;
      f.groundColor(x, z, h, ny / len, c);
      if (s.canopy) f.paintCanopy(x, z, c, s.canopy);
      col[k * 3] = c[0];
      col[k * 3 + 1] = c[1];
      col[k * 3 + 2] = c[2];
    }
  }

  const idx: number[] = [];
  for (let j = 0; j < s.cellsZ; j++) {
    for (let i = 0; i < s.cellsX; i++) {
      if (s.holeHalf !== undefined) {
        const cx = s.x0 + (i + 0.5) * s.res;
        const cz = s.z0 + (j + 0.5) * s.res;
        if (Math.abs(cx) < s.holeHalf && Math.abs(cz) < s.holeHalf) continue;
      }
      const a = j * nx + i;
      const b = a + 1;
      const d = a + nx;
      const e = d + 1;
      // Split along a->e (x0,z0)->(x1,z1): the same diagonal as the Rapier heightfield.
      idx.push(a, d, e, a, e, b);
    }
  }

  // Skirt: a ring of vertices dropped below each edge vertex.
  if (s.skirt > 0) {
    const edge: number[] = [];
    for (let i = 0; i < nx; i++) edge.push(i);
    for (let j = 1; j < nz; j++) edge.push(j * nx + nx - 1);
    for (let i = nx - 2; i >= 0; i--) edge.push((nz - 1) * nx + i);
    for (let j = nz - 2; j >= 1; j--) edge.push(j * nx);
    edge.forEach((src, n) => {
      const k = vCount + n;
      pos[k * 3] = pos[src * 3];
      pos[k * 3 + 1] = pos[src * 3 + 1] - s.skirt;
      pos[k * 3 + 2] = pos[src * 3 + 2];
      nor.set(nor.subarray(src * 3, src * 3 + 3), k * 3);
      col.set(col.subarray(src * 3, src * 3 + 3), k * 3);
    });
    for (let n = 0; n < edge.length; n++) {
      const a = edge[n];
      const b = edge[(n + 1) % edge.length];
      const a2 = vCount + n;
      const b2 = vCount + ((n + 1) % edge.length);
      // Double-sided by emitting both windings (skirts are seen from either side).
      idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2);
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export class Terrain {
  readonly group = new Group();

  constructor(fields: WorldFields, playableSize: number, material: Material, depth: Material) {
    this.group.name = 'terrain';
    const w = config.world;
    const half = playableSize / 2;
    const n = Math.round(playableSize / w.chunkSize);
    for (let cz = 0; cz < n; cz++) {
      for (let cx = 0; cx < n; cx++) {
        const x0 = -half + cx * w.chunkSize;
        const z0 = -half + cz * w.chunkSize;
        const near = buildTerrainGrid(fields, {
          x0, z0, cellsX: Math.round(w.chunkSize / w.nearRes), cellsZ: Math.round(w.chunkSize / w.nearRes), res: w.nearRes, skirt: w.skirtDepth,
        });
        const far = buildTerrainGrid(fields, {
          x0, z0, cellsX: Math.round(w.chunkSize / w.farRes), cellsZ: Math.round(w.chunkSize / w.farRes), res: w.farRes, skirt: w.skirtDepth, canopy: w.farCanopy,
        });
        // Geometry is built in world space; recentre it so LOD distances are measured from the chunk centre.
        const cx0 = x0 + w.chunkSize / 2;
        const cz0 = z0 + w.chunkSize / 2;
        near.translate(-cx0, 0, -cz0);
        far.translate(-cx0, 0, -cz0);
        const lod = new LOD();
        lod.position.set(cx0, 0, cz0);
        const mNear = new Mesh(near, material);
        mNear.receiveShadow = true;
        mNear.castShadow = true;
        mNear.customDepthMaterial = depth;
        const mFar = new Mesh(far, material);
        mFar.receiveShadow = true;
        lod.addLevel(mNear, 0);
        lod.addLevel(mFar, w.terrainLodDistance);
        lod.name = `chunk_${cx}_${cz}`;
        this.group.add(lod);
      }
    }
    // Outer landscape (hole over the playable area; skirts on chunks hide the seam).
    const cells = Math.round((w.outerExtent * 2) / w.outerRes);
    const outer = buildTerrainGrid(fields, {
      x0: -w.outerExtent, z0: -w.outerExtent, cellsX: cells, cellsZ: cells, res: w.outerRes, skirt: 0, holeHalf: half, canopy: w.outerCanopy,
    });
    const outerMesh = new Mesh(outer, material);
    outerMesh.receiveShadow = true;
    outerMesh.name = 'terrain_outer';
    this.group.add(outerMesh);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}
