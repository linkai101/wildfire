/**
 * Terrain meshes built from the HeightSampler: 100 m chunks over the map's
 * square and an apron around it, with two LODs (near/far vertex spacing; the
 * apron beyond `nearMargin` is far only) and skirts to hide cracks; plus one
 * coarse outer landscape mesh out to the ridgelines, its grid lined up with
 * the chunks' edges. Vertex-coloured by WorldFields.groundColor, with the
 * forest canopy painted in more strongly with distance so the detailed
 * square does not show as a patch.
 */
import { BufferAttribute, BufferGeometry, Group, LOD, Mesh, type Material } from 'three';
import { config } from '../config';
import type { RGB } from '../art/color';
import type { WorldFields } from './fields';
import type { Rect } from './levelTypes';
import { inRect, rectDistance } from './levelTypes';
import { smoothstep } from './noise';
import { gridSurfaceHeight } from './gridHeight';
import type { HeightSampler } from './HeightSampler';

interface GridSpec {
  x0: number;
  z0: number;
  cellsX: number;
  cellsZ: number;
  res: number;
  skirt: number;
  /** Skip cells whose centre is inside this rectangle (outer mesh hole). */
  hole?: Rect;
  /**
   * Vertex spacing of the chunks that fill the hole. The hole's edge gets a curtain from each coarse
   * cell edge to the ground sampled at this spacing (where the chunks' edge vertices are), so no crack
   * opens where a coarse edge cuts across a hill.
   */
  stitch?: number;
  /** 0..1: paint forest canopy colour (far LODs and outer landscape), fixed or by position. */
  canopy?: number | ((x: number, z: number) => number);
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
      const canopy = typeof s.canopy === 'function' ? s.canopy(x, z) : s.canopy;
      if (canopy) f.paintCanopy(x, z, c, canopy);
      col[k * 3] = c[0];
      col[k * 3 + 1] = c[1];
      col[k * 3 + 2] = c[2];
    }
  }

  const idx: number[] = [];
  for (let j = 0; j < s.cellsZ; j++) {
    for (let i = 0; i < s.cellsX; i++) {
      if (s.hole && inRect(s.hole, s.x0 + (i + 0.5) * s.res, s.z0 + (j + 0.5) * s.res)) continue;
      const a = j * nx + i;
      const b = a + 1;
      const d = a + nx;
      const e = d + 1;
      // Split along a->e (x0,z0)->(x1,z1): the same diagonal as the Rapier heightfield.
      idx.push(a, d, e, a, e, b);
    }
  }

  // Triangles of the surface itself (the skirt's follow), for shadow casting.
  const surfaceCount = idx.length;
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

  let attrs = { pos, nor, col };
  if (s.hole && s.stitch) attrs = stitchHole(f, s, s.hole, s.stitch, attrs, idx);

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(attrs.pos, 3));
  g.setAttribute('normal', new BufferAttribute(attrs.nor, 3));
  g.setAttribute('color', new BufferAttribute(attrs.col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  g.userData.surfaceCount = surfaceCount;
  return g;
}

/**
 * Let a terrain mesh cast shadows from its surface only: its skirt's top edge
 * would otherwise cast a thin straight shadow along each chunk border when the
 * sun is low. The draw range is cut to the surface for the shadow pass alone.
 */
function castFromSurface(m: Mesh, depth: Material): void {
  const surface = m.geometry.userData.surfaceCount as number;
  m.castShadow = true;
  m.customDepthMaterial = depth;
  m.onBeforeShadow = (_r, _o, _c, _s, geometry) => geometry.setDrawRange(0, surface);
  m.onAfterShadow = (_r, _o, _c, _s, geometry) => geometry.setDrawRange(0, Infinity);
}

type Attrs = { pos: Float32Array<ArrayBuffer>; nor: Float32Array<ArrayBuffer>; col: Float32Array<ArrayBuffer> };

/**
 * Curtains along the hole's edge: for each coarse cell edge there, a double-sided fan from the edge's
 * first vertex through the ground sampled every `step` along it, which is where the finer chunk
 * edge runs. Appends vertices and indices; returns the grown attributes.
 */
function stitchHole(f: WorldFields, s: GridSpec, hole: Rect, step: number, a: Attrs, idx: number[]): Attrs {
  const nx = s.cellsX + 1;
  const n = Math.round(s.res / step);
  if (n < 2) return a;
  const isHole = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < s.cellsX && j < s.cellsZ && inRect(hole, s.x0 + (i + 0.5) * s.res, s.z0 + (j + 0.5) * s.res);
  // Coarse edges (vertex index pairs) between a kept cell and a hole cell.
  const edges: [number, number][] = [];
  for (let j = 0; j < s.cellsZ; j++)
    for (let i = 0; i < s.cellsX; i++) {
      if (isHole(i, j)) continue;
      const v = j * nx + i;
      if (isHole(i, j - 1)) edges.push([v, v + 1]);
      if (isHole(i, j + 1)) edges.push([v + nx, v + nx + 1]);
      if (isHole(i - 1, j)) edges.push([v, v + nx]);
      if (isHole(i + 1, j)) edges.push([v + 1, v + nx + 1]);
    }
  const extra = edges.length * (n - 1);
  const base = a.pos.length / 3;
  const pos = new Float32Array((base + extra) * 3);
  const nor = new Float32Array((base + extra) * 3);
  const col = new Float32Array((base + extra) * 3);
  pos.set(a.pos);
  nor.set(a.nor);
  col.set(a.col);
  const c: RGB = [0, 0, 0];
  const canopy = (x: number, z: number) => (typeof s.canopy === 'function' ? s.canopy(x, z) : (s.canopy ?? 0));
  let k = base;
  for (const [va, vb] of edges) {
    const ax = pos[va * 3], az = pos[va * 3 + 2], bx = pos[vb * 3], bz = pos[vb * 3 + 2];
    const ring = [va];
    for (let t = 1; t < n; t++) {
      const x = ax + ((bx - ax) * t) / n;
      const z = az + ((bz - az) * t) / n;
      const h = f.sampler.height(x, z);
      pos.set([x, h, z], k * 3);
      // Shade like the surrounding ground: the coarse edge's normal.
      nor.set(nor.subarray(va * 3, va * 3 + 3), k * 3);
      f.groundColor(x, z, h, nor[va * 3 + 1], c);
      const cp = canopy(x, z);
      if (cp) f.paintCanopy(x, z, c, cp);
      col.set(c, k * 3);
      ring.push(k++);
    }
    ring.push(vb);
    for (let t = 1; t < ring.length - 1; t++) idx.push(va, ring[t], ring[t + 1], va, ring[t + 1], ring[t]);
  }
  return { pos, nor, col };
}

export class Terrain {
  readonly group = new Group();

  /** Chunk terrain: the map's square plus the apron, in whole chunks lined up with the square. */
  static extentOf(playable: Rect): Rect {
    const w = config.world;
    const a = Math.ceil(w.apron / w.chunkSize) * w.chunkSize;
    return { minX: playable.minX - a, minZ: playable.minZ - a, maxX: playable.maxX + a, maxZ: playable.maxZ + a };
  }

  /**
   * Ground height at (x, z) as the coarsest mesh drawn there shows it (the far
   * chunk LOD inside the apron, the outer landscape beyond), for placing
   * distant props so they do not float over a sagging coarse hilltop.
   */
  static coarseHeight(sampler: Pick<HeightSampler, 'height'>, playable: Rect, x: number, z: number): number {
    const w = config.world;
    const e = Terrain.extentOf(playable);
    // The outer grid starts a whole number of cells from the chunks' corner, so both line up with it.
    const res = inRect(e, x, z) ? w.farRes : w.outerRes;
    return gridSurfaceHeight((px, pz) => sampler.height(px, pz), e.minX, e.minZ, res, x, z);
  }

  /**
   * Ground height at (x, z) as the near (detailed) mesh draws it: the grid's
   * flat triangles, which sit below the smooth sampler on hilltops and above it
   * in hollows. For things laid on the ground (a hose) that must not sink into it.
   */
  static nearHeight(sampler: Pick<HeightSampler, 'height'>, playable: Rect, x: number, z: number): number {
    const e = Terrain.extentOf(playable);
    return gridSurfaceHeight((px, pz) => sampler.height(px, pz), e.minX, e.minZ, config.world.nearRes, x, z);
  }

  /** `playable`: the map's square (a whole number of chunks). */
  constructor(fields: WorldFields, playable: Rect, material: Material, depth: Material) {
    this.group.name = 'terrain';
    const w = config.world;
    const extent = Terrain.extentOf(playable);
    const nx = Math.round((extent.maxX - extent.minX) / w.chunkSize);
    const nz = Math.round((extent.maxZ - extent.minZ) / w.chunkSize);
    // No canopy paint inside the map, where every tree is drawn (the near LOD has none either, so the
    // LOD switch shows no colour change); it fades in across the apron, to farCanopy at the outer landscape.
    const farCanopy = (x: number, z: number) => w.farCanopy * smoothstep(0, extent.maxX - playable.maxX, rectDistance(playable, x, z));
    for (let cz = 0; cz < nz; cz++) {
      for (let cx = 0; cx < nx; cx++) {
        const x0 = extent.minX + cx * w.chunkSize;
        const z0 = extent.minZ + cz * w.chunkSize;
        // Geometry is built in world space; recentre it so LOD distances are measured from the chunk centre.
        const cx0 = x0 + w.chunkSize / 2;
        const cz0 = z0 + w.chunkSize / 2;
        // Near LOD only for chunks that reach within nearMargin of the play area (half a diagonal from the centre).
        const withNear = inRect(playable, cx0, cz0, w.nearMargin + w.chunkSize / 2) && fields.playDistance(cx0, cz0) <= w.nearMargin + w.chunkSize * Math.SQRT1_2;
        const far = buildTerrainGrid(fields, {
          x0, z0, cellsX: Math.round(w.chunkSize / w.farRes), cellsZ: Math.round(w.chunkSize / w.farRes), res: w.farRes, skirt: w.skirtDepth, canopy: farCanopy,
        });
        far.translate(-cx0, 0, -cz0);
        const lod = new LOD();
        lod.position.set(cx0, 0, cz0);
        if (withNear) {
          const near = buildTerrainGrid(fields, {
            x0, z0, cellsX: Math.round(w.chunkSize / w.nearRes), cellsZ: Math.round(w.chunkSize / w.nearRes), res: w.nearRes, skirt: w.skirtDepth,
          });
          near.translate(-cx0, 0, -cz0);
          const mNear = new Mesh(near, material);
          mNear.receiveShadow = true;
          castFromSurface(mNear, depth);
          lod.addLevel(mNear, 0);
        }
        const mFar = new Mesh(far, material);
        mFar.receiveShadow = true;
        lod.addLevel(mFar, withNear ? w.terrainLodDistance : 0);
        lod.name = `chunk_${cx}_${cz}`;
        this.group.add(lod);
      }
    }
    // Outer landscape around the chunks (a hole over them, stitched to their edge). Its grid starts
    // a whole number of cells from the chunks' corner, so cell edges fall on the hole's edges.
    const r = w.outerRes;
    const k = Math.ceil(w.outerExtent / r);
    const outer = buildTerrainGrid(fields, {
      x0: extent.minX - k * r,
      z0: extent.minZ - k * r,
      cellsX: Math.round((extent.maxX - extent.minX) / r) + 2 * k,
      cellsZ: Math.round((extent.maxZ - extent.minZ) / r) + 2 * k,
      res: r,
      skirt: 0,
      hole: extent,
      stitch: w.farRes,
      // The far chunks' canopy at the hole's edge, deepening to the outer landscape's further out.
      canopy: (x, z) => w.farCanopy + (w.outerCanopy - w.farCanopy) * Math.min(1, rectDistance(extent, x, z) / w.canopyFade),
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
