/**
 * Kit ground cover near the camera: clover, ferns, leafy plants, mushrooms,
 * fallen petals and reeds, chosen per spot by habitat (habitat.ts), so the
 * forest floor, open meadow, lake shore and trail edges each grow their own
 * mix. Scatter is deterministic per 16 m tile (cached), streamed in nearest
 * first on a per-frame budget and refilled as tiles arrive, like Grass. One InstancedMesh per model part; the
 * outer edge is dither-faded by the material's LOD band.
 */
import { Color, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type Group } from 'three';
import { config } from '../config';
import type { WorldFields } from './fields';
import type { Habitat, HabitatName } from './habitat';
import { pickHabitat } from './habitat';
import { Noise2D, hash2, mulberry32 } from './noise';
import { pickWeighted } from './scatter';
import type { KitLibrary, KitModel } from './kit/KitLibrary';
import { prepareKitModel, type Band, type KitStyles } from './kit/KitStyles';
import { kitModels, resolveModels, styleKey } from './kit/manifest';
import { TileStream } from './tileStream';

const TILE = 16;

interface ModelBatch {
  model: KitModel;
  meshes: InstancedMesh[];
  capacity: number;
}

/** Per tile: instance matrices and tints, grouped by model name. */
type Tile = Map<string, { matrices: number[]; tints: number[] }>;

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _p = new Vector3();
const _s = new Vector3();
const _c = new Color();
const _hab: Habitat = { forestFloor: 0, meadow: 0, shore: 0, trailEdge: 0, dryness: 0 };
const _n: [number, number, number] = [0, 1, 0];

export class GroundCover {
  private batches = new Map<string, ModelBatch>();
  private tiles = new TileStream<Tile>({ tile: TILE, build: (tx, tz) => this.buildTile(tx, tz) });
  private enabled = config.groundCover.enabled;
  private clumps = new Noise2D(5151);

  constructor(
    private fields: WorldFields,
    private kit: KitLibrary,
    private styles: KitStyles,
    private group: Group,
  ) {}

  /** Meshes for a model, made on first use. */
  private batch(name: string): ModelBatch | null {
    const found = this.batches.get(name);
    if (found) return found;
    const model = this.kit.models.get(name);
    const def = kitModels[name];
    if (!model || !def) return null;
    prepareKitModel(model, def.category);
    const b: ModelBatch = { model, meshes: [], capacity: 0 };
    this.batches.set(name, b);
    this.grow(b, 256);
    return b;
  }

  /** (Re)create a batch's meshes with room for `capacity` instances. */
  private grow(b: ModelBatch, capacity: number): void {
    for (const m of b.meshes) {
      this.group.remove(m);
      m.dispose();
    }
    const name = b.model.name;
    const cat = kitModels[name].category;
    const gc = () => config.groundCover;
    const band: Band = () => ({ near: null, far: gc().radius - gc().fade / 2, fade: gc().fade });
    b.meshes = b.model.parts.map((part) => {
      const handle = this.styles.get(styleKey(name, part.material), part.material, cat, 'cover', band);
      const mesh = new InstancedMesh(part.geometry, handle.material, capacity);
      mesh.customDepthMaterial = handle.depth;
      mesh.setColorAt(0, _c.setScalar(1));
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.name = `cover:${name}:${part.material}`;
      this.group.add(mesh);
      return mesh;
    });
    b.capacity = capacity;
  }

  private buildTile(tx: number, tz: number): Tile {
    const gc = config.groundCover;
    const f = this.fields;
    const s = f.sampler;
    const tile: Tile = new Map();
    const n = Math.round(TILE / gc.cell);
    const cell = TILE / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const r = mulberry32(hash2(tx * n + i, tz * n + j, 9137));
        const x = tx * TILE + (i + r()) * cell;
        const z = tz * TILE + (j + r()) * cell;
        if (!f.isWalkable(x, z)) continue;
        if (s.trailWeight(x, z) > 0.3) continue;
        if (s.pavedEdgeDistance(x, z, config.roads.shoulderWidth) < config.roads.plantGap) continue;
        const h = s.height(x, z);
        if (s.waterLevel !== null && h < s.waterLevel + config.kit.waterClearance) continue;
        s.normal(x, z, 1, _n);
        if (1 - _n[1] > gc.maxSlope) continue;
        const hab = f.habitat(x, z, h, _hab);
        const kind: HabitatName = pickHabitat(hab, r());
        if (kind !== 'shore' && r() < s.lakebed(x, z) * gc.lakebedBare) continue;
        const rule = gc.habitats[kind];
        const clump = this.clumps.noise(x / gc.clumpScale, z / gc.clumpScale) * 0.5 + 0.5;
        if (r() > rule.density * (1 - gc.clumping + 2 * gc.clumping * clump)) continue;
        const set = pickWeighted(rule.models, r());
        if (!set) continue;
        const members = resolveModels(set);
        if (members.length === 0) continue;
        const name = members[Math.floor(r() * members.length)];
        const [s0, s1] = gc.scale[set] ?? [1, 1];
        const scale = s0 + r() * (s1 - s0);
        // Lean with the ground a little, so plants on slopes do not stand out.
        _e.set(Math.asin(Math.max(-1, Math.min(1, _n[2]))) * gc.followGround, r() * Math.PI * 2, -Math.asin(Math.max(-1, Math.min(1, _n[0]))) * gc.followGround);
        _q.setFromEuler(_e);
        _m.compose(_p.set(x, h - gc.sink * scale, z), _q, _s.setScalar(scale));
        let list = tile.get(name);
        if (!list) tile.set(name, (list = { matrices: [], tints: [] }));
        list.matrices.push(..._m.elements);
        list.tints.push(1 + (r() - 0.5) * 2 * config.kit.tintJitter);
      }
    }
    return tile;
  }

  update(cam: Vector3): void {
    const gc = config.groundCover;
    if (gc.enabled !== this.enabled) {
      this.enabled = gc.enabled;
      this.tiles.clear();
    }
    let live: Tile[] = [];
    if (gc.enabled) {
      // Too high to see any plants (free fly): keep what is there, build nothing.
      if (cam.y - this.fields.sampler.height(cam.x, cam.z) > gc.radius) return;
      if (!this.tiles.update(cam.x, cam.z, gc.radius + TILE / 2, gc.buildBudgetMs)) return;
      live = this.tiles.ready();
    }
    const counts = new Map<string, number>();
    for (const tile of live) tile.forEach((v, name) => counts.set(name, (counts.get(name) ?? 0) + v.tints.length));

    // Make sure every batch fits, then fill.
    counts.forEach((c, name) => {
      const b = this.batch(name);
      if (b && c > b.capacity) this.grow(b, Math.ceil(c * 1.3));
    });
    const filled = new Map<string, number>();
    for (const tile of live) {
      tile.forEach((v, name) => {
        const b = this.batches.get(name);
        if (!b) return;
        let at = filled.get(name) ?? 0;
        for (let i = 0; i < v.tints.length; i++, at++) {
          for (const mesh of b.meshes) {
            const im = mesh.instanceMatrix.array as Float32Array;
            for (let k = 0; k < 16; k++) im[at * 16 + k] = v.matrices[i * 16 + k];
            (mesh.instanceColor!.array as Float32Array).fill(v.tints[i], at * 3, at * 3 + 3);
          }
        }
        filled.set(name, at);
      });
    }
    this.batches.forEach((b, name) => {
      const c = filled.get(name) ?? 0;
      for (const mesh of b.meshes) {
        mesh.count = c;
        mesh.visible = c > 0;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    });
  }

  /** Config changed (tuning panel): rebuild tiles on the next update. */
  syncConfig(): void {
    this.tiles.clear();
  }

  /** Instances drawn (debug). */
  get count(): number {
    let n = 0;
    this.batches.forEach((b) => (n += b.meshes[0]?.count ?? 0));
    return n;
  }

  dispose(): void {
    this.batches.forEach((b) => b.meshes.forEach((m) => {
      this.group.remove(m);
      m.dispose();
    }));
    this.batches.clear();
    this.tiles.clear();
  }
}
