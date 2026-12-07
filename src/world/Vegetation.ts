/**
 * Instanced vegetation. Scatter is computed per chunk (inside the playable
 * area, larger outside); every instance is stored once and the LOD meshes
 * are refilled around the camera. Each species variant has parts per LOD
 * (one InstancedMesh each); the shader crossfades LODs with a dither.
 *
 * Everything comes from the kit: trees use the full model near, a reduced
 * copy (kitLod.ts) mid-distance and a card baked from the model
 * (impostor.ts) far away; rocks are kit granite at a single LOD. Placed kit
 * trees (level dressing, `kit` props) join as species `kit:<model>`.
 *
 * Cost control for a small playable area:
 *  - every tree LOD is limited to the view cone (plus a radius around the
 *    camera), so nothing behind the player is drawn
 *  - tree shadows come from shadow-only stand-ins (the reduced model, on
 *    SHADOW_ONLY_LAYER) for trees whose shadow can land in the shadow map,
 *    so near trees are not drawn a second time at full detail
 */
import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type WebGLRenderer } from 'three';
import { config } from '../config';
import type { Rect } from './levelTypes';
import { inRect } from './levelTypes';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import { SHADOW_ONLY_LAYER } from '../art/Lighting';
import type { WorldFields } from './fields';
import { scatterArea, type ScatterInstance } from './scatter';
import { inShadowRect, inViewCone, lodMask, viewConeHalf, type LodBands, type ShadowRect } from './vegLod';
import type { KitLibrary, KitModel } from './kit/KitLibrary';
import { prepareKitModel, type Band, type KitStyles } from './kit/KitStyles';
import { reduceKitModel } from './kit/kitLod';
import { bakeImpostor, type Impostor } from './kit/impostor';
import { resolveModels, styleKey, vegetationKitSets } from './kit/manifest';

interface LodPart {
  geometry: BufferGeometry;
  handle: StylisedMaterialHandle;
}

interface Variant {
  /** Parts drawn at each LOD (index = LOD). */
  lods: LodPart[][];
  /** Shadow-only stand-in parts (trees); none = the LOD meshes cast shadows themselves. */
  shadow: LodPart[];
  /** Trunk collider radius at scale 1 (before baseScale). */
  trunkRadius: number;
  /** Multiplies every instance's scale: kit models come in their own sizes. */
  baseScale: number;
  /** Geometry made here, disposed with the vegetation (kit library geometry is not). */
  owned: BufferGeometry[];
}

interface Species {
  name: string;
  variants: Variant[];
  /** Rocks: single LOD visible up to lod12. */
  singleLod?: boolean;
  castShadow: boolean;
  /** Trunk/hull colliders come from here (placed kit trees get theirs from KitDressing). */
  collide: boolean;
}

interface LodMesh {
  mesh: InstancedMesh;
  lod: number;
}

/** All instances of one species variant, plus its per-LOD meshes. */
interface Bucket {
  species: Species;
  variant: number;
  items: ScatterInstance[];
  matrices: Float32Array;
  colors: Float32Array;
  /** x, z per instance for distance tests. */
  pos: Float32Array;
  meshes: LodMesh[];
  /** Meshes grouped by LOD (one per part). */
  byLod: InstancedMesh[][];
  /** Shadow-only meshes (one per stand-in part). */
  shadow: InstancedMesh[];
  /** Instances close enough for LOD0/1 or shadows, gathered at the last far refresh. */
  near: Int32Array;
  nearCount: number;
}

export interface CollisionSource {
  kind: 'trunk' | 'rock';
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  /** Trunk radius (already scaled). */
  radius: number;
  hullKey?: string;
}

export interface Clearance {
  x: number;
  z: number;
  r: number;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();

/** Instances sit this far into the ground so bases never float on slopes. */
export const INSTANCE_SINK = 0.15;

export class Vegetation {
  readonly group = new Group();
  private buckets = new Map<string, Bucket>();
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastFx = 0;
  private lastFz = 0;
  private lastFy = 0;
  private lastSun = new Float32Array(6);
  private lastFarX = Infinity;
  private lastFarZ = Infinity;
  /** Shared tree variants by model name (a model used by several species is built once). */
  private treeCache = new Map<string, Variant>();
  private species = new Map<string, Species>();
  /** Far-card materials (one per baked impostor), owned here. */
  private farMats: StylisedMaterialHandle[] = [];
  private impostors: Impostor[] = [];

  constructor(
    fields: WorldFields,
    playable: Rect,
    clearances: Clearance[],
    extra: ScatterInstance[],
    private kit: KitLibrary,
    private kitStyles: KitStyles,
    private renderer: WebGLRenderer,
  ) {
    this.group.name = 'vegetation';
    const v = config.vegetation;

    for (const name of ['pine', 'oak']) {
      const variants = this.kitModels(name).map(({ model, set }) => this.treeVariant(model, config.kit.treeScale[set] ?? 1));
      if (variants.length) this.species.set(name, { name, variants, castShadow: true, collide: true });
    }
    const rocks = this.rockVariants();
    if (rocks.length) this.species.set('rock', { name: 'rock', variants: rocks, singleLod: true, castShadow: true, collide: true });

    const variantCounts: Record<string, number> = {};
    this.species.forEach((s, k) => (variantCounts[k] = s.variants.length));

    const sampler = fields.sampler;
    const wl = sampler.waterLevel;
    const nrm: [number, number, number] = [0, 1, 0];
    const accept = (x: number, z: number, species: string) => {
      const h = sampler.height(x, z);
      if (wl !== null && h < wl + (species === 'rock' ? -0.5 : v.lakeMargin * 0.15)) return false;
      if (sampler.lake && species !== 'rock' && sampler.lake.distance(x, z) < v.lakeMargin) return false;
      const hit = sampler.nearestPath(x, z);
      if (hit && hit.distance < hit.halfWidth + v.trailMargin) return false;
      sampler.normal(x, z, 1.5, nrm);
      if (1 - nrm[1] > (species === 'rock' ? v.maxSlope * 1.6 : v.maxSlope)) return false;
      for (const c of clearances) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return false;
      return true;
    };
    const scatterFields = {
      density: (x: number, z: number) => fields.forestDensity(x, z),
      species: (x: number, z: number) => fields.speciesAt(x, z),
      accept,
      height: (x: number, z: number) => sampler.height(x, z),
    };

    const w = config.world;
    const areas: { x0: number; z0: number; size: number; cell: number; outer: boolean }[] = [];
    const pw = playable.maxX - playable.minX;
    const n = Math.max(1, Math.round(pw / w.vegChunkSize));
    const vc = pw / n;
    // Fine scatter near the play area; the rest of the square, seen only from afar, as finely as the edge ring.
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x0 = playable.minX + i * vc, z0 = playable.minZ + j * vc;
        const near = fields.playDistance(x0 + vc / 2, z0 + vc / 2) <= w.detailMargin + vc * Math.SQRT1_2;
        areas.push({ x0, z0, size: vc, cell: near ? v.cellInner : v.cellEdge, outer: false });
      }
    // Outer chunks on a world-aligned grid around the playable area, out to outerTreeExtent.
    const oc = w.outerVegChunk;
    const cx = (playable.minX + playable.maxX) / 2;
    const cz = (playable.minZ + playable.maxZ) / 2;
    const ext = Math.min(w.outerExtent, w.outerTreeExtent);
    for (let x = Math.floor((cx - ext) / oc) * oc; x < cx + ext; x += oc)
      for (let z = Math.floor((cz - ext) / oc) * oc; z < cz + ext; z += oc) {
        if (x >= playable.minX && x + oc <= playable.maxX && z >= playable.minZ && z + oc <= playable.maxZ) continue;
        // Chunks near the edge scatter almost as finely as inside, so the forest does not thin out at the map's edge.
        const gap = Math.hypot(Math.max(0, playable.minX - (x + oc), x - playable.maxX), Math.max(0, playable.minZ - (z + oc), z - playable.maxZ));
        areas.push({ x0: x, z0: z, size: oc, cell: gap < v.edgeRing ? v.cellEdge : v.cellOuter, outer: true });
      }

    const seed = 1234;
    for (const a of areas) {
      const inst = scatterArea(
        { x0: a.x0, z0: a.z0, size: a.size, cell: a.cell, seed: a.outer ? seed + 1 : seed, scaleMin: v.scaleMin, scaleMax: v.scaleMax, tintJitter: v.tintJitter, variants: variantCounts },
        scatterFields,
      );
      for (const e of extra) if (e.x >= a.x0 && e.x < a.x0 + a.size && e.z >= a.z0 && e.z < a.z0 + a.size) inst.push(e);
      // Outer chunks may overlap the playable area, which the inner chunks already cover.
      this.addInstances(a.outer ? inst.filter((i) => i.species !== 'rock' && !inRect(playable, i.x, i.z)) : inst);
    }
    this.finalise();
  }

  /** Kit models of the sets listed for a scatter species (manifest.vegetationKitSets). */
  private kitModels(species: string): { model: KitModel; set: string }[] {
    const out: { model: KitModel; set: string }[] = [];
    for (const set of vegetationKitSets[species] ?? []) {
      for (const name of resolveModels(set)) {
        const model = this.kit.models.get(name);
        if (model) out.push({ model, set });
      }
    }
    return out;
  }

  /**
   * A tree variant: full kit model near, reduced model mid, baked card far,
   * and a coarser reduction as its shadow stand-in. Built once per model.
   */
  private treeVariant(model: KitModel, baseScale: number): Variant {
    const cached = this.treeCache.get(model.name);
    if (cached) return { ...cached, baseScale, owned: [] };
    const v = () => config.vegetation;
    const band0: Band = () => ({ near: null, far: v().lod01, fade: v().fade });
    const band1: Band = () => ({ near: v().lod01, far: v().lod12, fade: v().fade });
    const bandShadow: Band = () => ({ near: null, far: v().shadowDistance, fade: v().fade });
    prepareKitModel(model, 'tree');
    const style = (m: string, key: string, band: Band) => this.kitStyles.get(styleKey(model.name, m), m, 'tree', key, band);
    const near = model.parts.map((p) => ({ geometry: p.geometry, handle: style(p.material, 'veg0', band0) }));
    const reduced = reduceKitModel(model, config.kit.lod1);
    const mid = reduced.map((p) => ({ geometry: p.geometry, handle: style(p.material, 'veg1', band1) }));
    const coarse = reduceKitModel(model, config.kit.shadowLod);
    const shadow = coarse.map((p) => ({ geometry: p.geometry, handle: style(p.material, 'vegShadow', bandShadow) }));
    const imp = bakeImpostor(this.renderer, this.kit, model);
    this.impostors.push(imp);
    const far = createStylisedMaterial({
      billboard: true,
      flatten: true,
      map: imp.texture,
      alphaTest: config.kit.alphaTest,
      lod: { near: v().lod12, far: v().maxDistance, fade: v().fade * 1.5 },
      burn: 'card',
    });
    far.mapColor.value = 1;
    this.farMats.push(far);
    const variant: Variant = {
      lods: [near, mid, [{ geometry: imp.geometry, handle: far }]],
      shadow,
      trunkRadius: model.trunkRadius,
      baseScale,
      owned: [...reduced, ...coarse].map((r) => r.geometry),
    };
    this.treeCache.set(model.name, variant);
    return variant;
  }

  /** Species for a placed kit tree (`kit:<model>`), made on first use. */
  private placedTreeSpecies(name: string): Species | undefined {
    const model = this.kit.models.get(name.slice(4));
    if (!model) return undefined;
    const sp: Species = { name, variants: [this.treeVariant(model, 1)], castShadow: true, collide: false };
    this.species.set(name, sp);
    return sp;
  }

  /** Scattered boulders: kit granite, one LOD. */
  private rockVariants(): Variant[] {
    const band: Band = () => ({ near: null, far: config.vegetation.lod12, fade: config.vegetation.fade });
    return this.kitModels('rock').map(({ model }) => {
      prepareKitModel(model, 'rock');
      return {
        lods: [model.parts.map((p) => ({ geometry: p.geometry, handle: this.kitStyles.get(styleKey(model.name, p.material), p.material, 'rock', 'veg0', band) }))],
        shadow: [],
        trunkRadius: 0,
        baseScale: config.kit.scatterRockScale,
        owned: [],
      };
    });
  }

  /** Store every instance once; LOD meshes are refilled from these as the camera moves. */
  private addInstances(inst: ScatterInstance[]): void {
    for (const it of inst) {
      const key = `${it.species}:${it.variant}`;
      let b = this.buckets.get(key);
      if (!b) {
        const sp = this.species.get(it.species) ?? (it.species.startsWith('kit:') ? this.placedTreeSpecies(it.species) : undefined);
        if (!sp) continue;
        b = { species: sp, variant: it.variant % sp.variants.length, items: [], matrices: new Float32Array(0), colors: new Float32Array(0), pos: new Float32Array(0), meshes: [], byLod: [], shadow: [], near: new Int32Array(0), nearCount: 0 };
        this.buckets.set(key, b);
      }
      b.items.push(it);
    }
  }

  private finalise(): void {
    this.buckets.forEach((b) => {
      const n = b.items.length;
      b.matrices = new Float32Array(n * 16);
      b.colors = new Float32Array(n * 3);
      b.pos = new Float32Array(n * 2);
      b.near = new Int32Array(n);
      const variant = b.species.variants[b.variant];
      b.items.forEach((it, i) => {
        _q.setFromAxisAngle(_up, it.rotY);
        _m.compose(_p.set(it.x, it.y - INSTANCE_SINK, it.z), _q, _s.setScalar(it.scale * variant.baseScale));
        _m.toArray(b.matrices, i * 16);
        b.colors[i * 3] = b.colors[i * 3 + 1] = b.colors[i * 3 + 2] = it.tint;
        b.pos[i * 2] = it.x;
        b.pos[i * 2 + 1] = it.z;
      });
      const proxy = variant.shadow.length > 0;
      const make = (part: LodPart, lod: number) => {
        const mesh = new InstancedMesh(part.geometry, part.handle.material, n);
        mesh.customDepthMaterial = part.handle.depth;
        mesh.setColorAt(0, _c.setScalar(1));
        mesh.count = 0;
        // Instances are pre-selected around the camera; skip per-mesh culling.
        mesh.frustumCulled = false;
        b.meshes.push({ mesh, lod: b.species.singleLod ? -1 : lod });
        this.group.add(mesh);
        return mesh;
      };
      variant.lods.forEach((parts, lod) => {
        b.byLod.push(parts.map((part) => {
          const mesh = make(part, lod);
          mesh.castShadow = b.species.castShadow && !proxy && lod < 2;
          mesh.receiveShadow = lod < 2;
          return mesh;
        }));
      });
      if (b.species.castShadow) {
        b.shadow = variant.shadow.map((part) => {
          const mesh = make(part, -2);
          mesh.layers.set(SHADOW_ONLY_LAYER);
          mesh.castShadow = true;
          return mesh;
        });
      }
    });
  }

  /** Push config LOD distances to the far-card materials (kit bands sync through KitStyles). */
  syncConfig(): void {
    const v = config.vegetation;
    for (const h of this.farMats) {
      h.lod.set(v.lod12, v.maxDistance, v.fade * 1.5, 0);
      h.mapMipBoost.value = config.kit.mipAlphaBoost;
      h.material.alphaTest = h.depth.alphaTest = config.kit.alphaTest;
    }
    this.lastX = Infinity;
    this.lastFarX = Infinity;
  }

  /**
   * Refill the LOD meshes around the camera, in two tiers:
   *  - far cards, and the list of instances near enough for anything else,
   *    after moving `farRefreshDistance` (cards are cheap, so they are not
   *    cone-culled, and bands are widened by that distance; the shader's
   *    dithered fade does the exact cut)
   *  - LOD0/1 inside the view cone, and the shadow stand-ins of trees that can
   *    shade the shadow map, from that list after a small move, turn or
   *    sun change
   */
  update(cam: Vector3, forward: Vector3, hfovRad: number, vfovRad: number, sun: ShadowRect): void {
    const v = config.vegetation;
    let force = false;
    if (Math.hypot(cam.x - this.lastFarX, cam.z - this.lastFarZ) >= v.farRefreshDistance) {
      this.refreshFar(cam);
      force = true;
    }
    const fl = Math.hypot(forward.x, forward.z) || 1;
    const fx = forward.x / fl;
    const fz = forward.z / fl;
    const moved = Math.hypot(cam.x - this.lastX, cam.z - this.lastZ);
    const turned = fx * this.lastFx + fz * this.lastFz;
    const ls = this.lastSun;
    const sunMoved = Math.abs(sun.rx - ls[0]) + Math.abs(sun.ry - ls[1]) + Math.abs(sun.rz - ls[2]) + Math.abs(sun.ux - ls[3]) + Math.abs(sun.uy - ls[4]) + Math.abs(sun.uz - ls[5]);
    if (!force && moved < v.refreshDistance && turned > Math.cos((v.refreshAngleDeg * Math.PI) / 180) && Math.abs(forward.y - this.lastFy) < Math.sin((v.refreshAngleDeg * Math.PI) / 180) && sunMoved < v.refreshSun) return;
    this.lastX = cam.x;
    this.lastZ = cam.z;
    this.lastFx = fx;
    this.lastFz = fz;
    this.lastFy = forward.y;
    ls.set([sun.rx, sun.ry, sun.rz, sun.ux, sun.uy, sun.uz]);
    const bands: LodBands = { lod01: v.lod01, lod12: v.lod12, max: v.maxDistance, fade: v.fade, fade2: v.fade * 1.5 };
    // Margin covers turning up to the refresh angle before the next refill.
    const cosHalf = Math.cos(Math.min(Math.PI, viewConeHalf(hfovRad, vfovRad, forward.y) + ((v.refreshAngleDeg + v.coneMarginDeg) * Math.PI) / 180));
    const coneNear2 = v.coneNear ** 2;
    const shadow2 = (v.shadowDistance + v.fade / 2) ** 2;
    const shadowMargin = v.shadowMargin + v.refreshDistance;
    this.buckets.forEach((b) => {
      const counts = [0, 0];
      let shadowCount = 0;
      const single = !!b.species.singleLod;
      const targets = single ? b.byLod : b.byLod.slice(0, 2);
      for (let j = 0; j < b.nearCount; j++) {
        const i = b.near[j];
        const dx = b.pos[i * 2] - cam.x;
        const dz = b.pos[i * 2 + 1] - cam.z;
        const d2 = dx * dx + dz * dz;
        const off = i * 16;
        if (b.shadow.length && d2 <= shadow2 && inShadowRect(b.pos[i * 2], b.matrices[off + 13], b.pos[i * 2 + 1], sun, shadowMargin)) {
          const c = shadowCount++;
          for (const mesh of b.shadow) (mesh.instanceMatrix.array as Float32Array).set(b.matrices.subarray(off, off + 16), c * 16);
        }
        // Rocks cast their own shadows, so they are not cone-culled.
        if (!single && d2 > coneNear2 && !inViewCone(dx, dz, fx, fz, cosHalf)) continue;
        const mask = lodMask(Math.sqrt(d2), bands, single);
        for (let k = 0; k < targets.length; k++) {
          if (!(mask & (1 << k))) continue;
          const c = counts[k]++;
          for (const mesh of targets[k]) copyInstance(mesh, b, i, c);
        }
      }
      targets.forEach((meshes, k) => meshes.forEach((mesh) => commit(mesh, counts[k])));
      b.shadow.forEach((mesh) => commit(mesh, shadowCount, false));
    });
  }

  /** Far cards for every instance in (a widened) LOD2 band, and the near list. */
  private refreshFar(cam: Vector3): void {
    const v = config.vegetation;
    this.lastFarX = cam.x;
    this.lastFarZ = cam.z;
    const fade2 = v.fade * 1.5;
    const slack = v.farRefreshDistance;
    const reach2 = (Math.max(v.lod12 + fade2 / 2, v.shadowDistance + v.fade / 2) + slack) ** 2;
    const farFrom2 = Math.max(0, v.lod12 - fade2 / 2 - slack) ** 2;
    const farTo2 = (v.maxDistance + fade2 / 2 + slack) ** 2;
    this.buckets.forEach((b) => {
      const cards = b.species.singleLod ? undefined : b.byLod[2];
      let nearCount = 0;
      let c = 0;
      const n = b.pos.length / 2;
      for (let i = 0; i < n; i++) {
        const dx = b.pos[i * 2] - cam.x;
        const dz = b.pos[i * 2 + 1] - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= reach2) b.near[nearCount++] = i;
        if (cards && d2 >= farFrom2 && d2 <= farTo2) {
          for (const mesh of cards) copyInstance(mesh, b, i, c);
          c++;
        }
      }
      b.nearCount = nearCount;
      cards?.forEach((mesh) => commit(mesh, c));
    });
  }

  /**
   * Instances that need colliders near the player: trunks (cylinders) and
   * scattered rocks (convex hulls). Only inside the playable area.
   */
  collisionSources(inside: (x: number, z: number) => boolean): CollisionSource[] {
    const out: CollisionSource[] = [];
    this.buckets.forEach((b) => {
      const variant = b.species.variants[b.variant];
      for (const it of b.items) {
        if (!b.species.collide || !inside(it.x, it.z)) continue;
        if (b.species.singleLod) {
          out.push({ kind: 'rock', x: it.x, y: it.y - INSTANCE_SINK, z: it.z, scale: it.scale * variant.baseScale, rotY: it.rotY, radius: 0, hullKey: `${b.species.name}:${b.variant}` });
        } else {
          const scale = it.scale * variant.baseScale;
          out.push({ kind: 'trunk', x: it.x, y: it.y, z: it.z, scale, rotY: it.rotY, radius: variant.trunkRadius * scale });
        }
      }
    });
    return out;
  }

  /** Geometry used for a rock's convex hull, keyed like CollisionSource.hullKey. */
  hullGeometry(key: string): BufferGeometry | null {
    const [name, v] = key.split(':');
    return this.species.get(name)?.variants[Number(v)]?.lods[0][0]?.geometry ?? null;
  }

  /** Instances currently drawn at the nearest LOD (debug overlay). */
  get instanceCount(): number {
    let n = 0;
    // One mesh per part: count the first part of LOD 0 only.
    this.buckets.forEach((b) => (n += b.byLod[0]?.[0]?.count ?? 0));
    return n;
  }

  /** Every scattered or placed instance: position and whether it is a rock (maps, tools). */
  forEachInstance(fn: (x: number, z: number, rock: boolean) => void): void {
    this.buckets.forEach((b) => {
      const rock = !!b.species.singleLod;
      for (let i = 0; i < b.pos.length; i += 2) fn(b.pos[i], b.pos[i + 1], rock);
    });
  }

  get totalInstances(): number {
    let n = 0;
    this.buckets.forEach((b) => (n += b.pos.length / 2));
    return n;
  }

  dispose(): void {
    this.buckets.forEach((b) => b.meshes.forEach((m) => m.mesh.dispose()));
    this.species.forEach((s) => s.variants.forEach((v) => v.owned.forEach((g) => g.dispose())));
    for (const h of this.farMats) {
      h.material.dispose();
      h.depth.dispose();
    }
    this.impostors.forEach((i) => i.dispose());
  }
}

/** Copy instance `i` of a bucket into slot `slot` of a mesh. */
function copyInstance(mesh: InstancedMesh, b: Bucket, i: number, slot: number): void {
  (mesh.instanceMatrix.array as Float32Array).set(b.matrices.subarray(i * 16, i * 16 + 16), slot * 16);
  (mesh.instanceColor!.array as Float32Array).set(b.colors.subarray(i * 3, i * 3 + 3), slot * 3);
}

/** Upload the first `count` instances of a refilled mesh. */
function commit(mesh: InstancedMesh, count: number, colors = true): void {
  mesh.count = count;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (colors) {
    mesh.instanceColor!.clearUpdateRanges();
    mesh.instanceColor!.addUpdateRange(0, count * 3);
    mesh.instanceColor!.needsUpdate = true;
  }
  mesh.visible = count > 0;
}
