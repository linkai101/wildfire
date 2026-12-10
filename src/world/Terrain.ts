/**
 * Terrain meshes built from the HeightSampler: 100 m chunks on a world grid
 * over every area's square and an apron around them (the world's extent),
 * with two LODs (near/far vertex spacing; chunks beyond `nearMargin` of every
 * play area are far only) and skirts to hide cracks; plus one coarse outer
 * landscape mesh out to the ridgelines, its grid lined up with the chunks'
 * edges. Vertex-coloured by WorldFields.groundColor, with the forest canopy
 * painted in more strongly with distance so the detailed squares do not show
 * as patches.
 */
import { BufferAttribute, BufferGeometry, Group, LOD, Mesh, type Material, type Vector3 } from 'three';
import { config } from '../config';
import type { WorldFields } from './fields';
import type { Rect } from './levelTypes';
import { inRect, rectDistance } from './levelTypes';
import { smoothstep } from './noise';
import { unionRect } from './worldDef';
import { gridSurfaceHeight } from './gridHeight';
import type { HeightSampler } from './HeightSampler';

import { terrainGridArrays, type GridArrays, type GridSpec } from './terrainGrid';

/** A terrain grid as a BufferGeometry (from terrainGridArrays, here or in the worker). */
export function gridGeometry(a: GridArrays): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new BufferAttribute(a.nor, 3));
  g.setAttribute('color', new BufferAttribute(a.col, 3));
  g.setIndex(new BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  g.userData.surfaceCount = a.surfaceCount;
  return g;
}

export function buildTerrainGrid(f: WorldFields, s: GridSpec): BufferGeometry {
  return gridGeometry(terrainGridArrays(f, s));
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

/** Builds near-LOD chunks somewhere (the terrain worker) and hands them back through Terrain.receive. */
export interface NearBuilder {
  request(key: string, x0: number, z0: number): void;
}

interface Chunk {
  key: string;
  x0: number;
  z0: number;
  /** Centre. */
  cx: number;
  cz: number;
  lod: LOD;
  /** Within nearMargin of a play area: gets a near LOD when the camera comes close. */
  eligible: boolean;
  near: Mesh | null;
  /** Requested, not yet back. */
  asked: boolean;
}

export class Terrain {
  readonly group = new Group();
  private chunks: Chunk[] = [];
  private byKey = new Map<string, Chunk>();
  private inFlight = 0;
  /** The chunks' extent: every area's square plus the apron, in whole chunks of the world grid. */
  readonly extent: Rect;

  /** The chunk extent around these squares (the areas'): grown by the apron, out to the world's chunk grid. */
  static extentOf(squares: Rect[]): Rect {
    const w = config.world;
    const c = w.chunkSize;
    const r = unionRect(squares);
    return {
      minX: Math.floor((r.minX - w.apron) / c) * c,
      minZ: Math.floor((r.minZ - w.apron) / c) * c,
      maxX: Math.ceil((r.maxX + w.apron) / c) * c,
      maxZ: Math.ceil((r.maxZ + w.apron) / c) * c,
    };
  }

  /**
   * Ground height at (x, z) as the coarsest mesh drawn there shows it (the far
   * chunk LOD inside the extent, the outer landscape beyond), for placing
   * distant things so they do not float over a sagging coarse hilltop.
   */
  coarseHeight(x: number, z: number): number {
    const w = config.world;
    const e = this.extent;
    // The outer grid starts a whole number of cells from the chunks' corner, so both line up with it.
    const res = inRect(e, x, z) ? w.farRes : w.outerRes;
    return gridSurfaceHeight((px, pz) => this.sampler.height(px, pz), e.minX, e.minZ, res, x, z);
  }

  /**
   * Ground height at (x, z) as the near (detailed) mesh draws it: the grid's
   * flat triangles, which sit below the smooth sampler on hilltops and above it
   * in hollows. For things laid on the ground (a hose) that must not sink into it.
   */
  nearHeight(x: number, z: number): number {
    const e = this.extent;
    return gridSurfaceHeight((px, pz) => this.sampler.height(px, pz), e.minX, e.minZ, config.world.nearRes, x, z);
  }

  private sampler: HeightSampler;

  /**
   * Far-LOD chunks and the outer landscape are built here, now. Near-LOD
   * chunks come from `near` (the terrain worker) as the camera nears them
   * (`update`); without it they are built here, one per update.
   */
  constructor(
    private fields: WorldFields,
    private material: Material,
    private depth: Material,
    private near: NearBuilder | null = null,
  ) {
    this.group.name = 'terrain';
    this.sampler = fields.sampler;
    const w = config.world;
    const extent = (this.extent = Terrain.extentOf(fields.squares));
    const nx = Math.round((extent.maxX - extent.minX) / w.chunkSize);
    const nz = Math.round((extent.maxZ - extent.minZ) / w.chunkSize);
    // No canopy paint inside the squares, where every tree is drawn (the near LOD has none either, so the
    // LOD switch shows no colour change); it fades in across the apron, to farCanopy at the outer landscape.
    const squareDistance = (x: number, z: number) => Math.min(...fields.squares.map((r) => rectDistance(r, x, z)));
    const farCanopy = (x: number, z: number) => w.farCanopy * smoothstep(0, w.apron, squareDistance(x, z));
    for (let cz = 0; cz < nz; cz++) {
      for (let cx = 0; cx < nx; cx++) {
        const x0 = extent.minX + cx * w.chunkSize;
        const z0 = extent.minZ + cz * w.chunkSize;
        // Geometry is built in world space; recentre it so LOD distances are measured from the chunk centre.
        const cx0 = x0 + w.chunkSize / 2;
        const cz0 = z0 + w.chunkSize / 2;
        // Near LOD only for chunks that reach within nearMargin of the walkable world (half a diagonal from the centre).
        const withNear = rectDistance(fields.walkable, cx0, cz0) <= w.nearMargin + w.chunkSize * Math.SQRT1_2;
        const far = buildTerrainGrid(fields, {
          x0, z0, cellsX: Math.round(w.chunkSize / w.farRes), cellsZ: Math.round(w.chunkSize / w.farRes), res: w.farRes, skirt: w.skirtDepth, canopy: farCanopy,
        });
        far.translate(-cx0, 0, -cz0);
        const lod = new LOD();
        lod.position.set(cx0, 0, cz0);
        const mFar = new Mesh(far, material);
        mFar.receiveShadow = true;
        // Alone it always shows; once a near level arrives (at 0), it shows from terrainLodDistance.
        lod.addLevel(mFar, withNear ? w.terrainLodDistance : 0);
        lod.name = `chunk_${cx}_${cz}`;
        this.group.add(lod);
        const key = `${cx},${cz}`;
        const chunk: Chunk = { key, x0, z0, cx: cx0, cz: cz0, lod, eligible: withNear, near: null, asked: false };
        this.chunks.push(chunk);
        this.byKey.set(key, chunk);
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

  /**
   * Near LODs follow the camera: ask for those of eligible chunks within
   * `world.nearStreamRadius` (nearest first, at most `world.nearInFlight` at a
   * time), and drop those a chunk further out. Until one arrives its chunk
   * shows the far LOD.
   */
  update(cam: Vector3): void {
    const w = config.world;
    const reach = w.nearStreamRadius;
    const drop = reach + w.chunkSize;
    const wanted: { d: number; c: Chunk }[] = [];
    for (const c of this.chunks) {
      if (!c.eligible) continue;
      const d = Math.hypot(cam.x - c.cx, cam.z - c.cz);
      if (c.near && d > drop) this.dropNear(c);
      else if (!c.near && !c.asked && d <= reach) wanted.push({ d, c });
    }
    if (!wanted.length) return;
    wanted.sort((a, b) => a.d - b.d);
    for (const { c } of wanted) {
      if (this.near && this.inFlight >= w.nearInFlight) break;
      c.asked = true;
      this.inFlight++;
      if (this.near) {
        this.near.request(c.key, c.x0, c.z0);
        continue;
      }
      // No worker: build here, one per update.
      const cells = Math.round(w.chunkSize / w.nearRes);
      const g = buildTerrainGrid(this.fields, { x0: c.x0, z0: c.z0, cellsX: cells, cellsZ: cells, res: w.nearRes, skirt: w.skirtDepth });
      g.translate(-c.cx, 0, -c.cz);
      this.attachNear(c, g);
      break;
    }
  }

  /** A near-LOD chunk from the worker (arrays already recentred on the chunk). */
  receive(key: string, arrays: GridArrays): void {
    const c = this.byKey.get(key);
    if (!c || !c.asked) return;
    this.attachNear(c, gridGeometry(arrays));
  }

  /** Eligible chunks within the near LOD's reach of `at` that still show the far LOD: 0 when the ground near the camera is fully detailed. */
  pendingNear(at: Vector3): number {
    const r = config.world.terrainLodDistance + config.world.chunkSize / 2;
    let n = 0;
    for (const c of this.chunks) if (c.eligible && !c.near && Math.hypot(at.x - c.cx, at.z - c.cz) <= r) n++;
    return n;
  }

  /** Near-LOD chunks built now (debug overlay). */
  get nearCount(): number {
    let n = 0;
    for (const c of this.chunks) if (c.near) n++;
    return n;
  }

  private attachNear(c: Chunk, g: BufferGeometry): void {
    c.asked = false;
    this.inFlight = Math.max(0, this.inFlight - 1);
    if (c.near) this.dropNear(c);
    const mesh = new Mesh(g, this.material);
    mesh.receiveShadow = true;
    castFromSurface(mesh, this.depth);
    c.near = mesh;
    c.lod.addLevel(mesh, 0);
  }

  private dropNear(c: Chunk): void {
    if (!c.near) return;
    c.lod.removeLevel(0);
    c.near.geometry.dispose();
    c.near = null;
    // With one level left, LOD.update no longer sets visibility: show the far LOD.
    const far = c.lod.levels[0];
    if (far) far.object.visible = true;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}
