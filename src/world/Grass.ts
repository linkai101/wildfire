/**
 * Grass tufts near the camera: deterministic per-tile scatter (cached), one
 * InstancedMesh refilled when the camera crosses a tile, dither-faded at the
 * edge of the radius. Tufts take the ground colour so they blend into it.
 */
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import { config } from '../config';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import type { RGB } from '../art/color';
import type { WorldFields } from './fields';
import { hash2, mulberry32, smoothstep } from './noise';
import { GeoBuilder } from './props/geomKit';

const TILE = 16;

interface Tile {
  matrices: Float32Array;
  colors: Float32Array;
  count: number;
}

function buildTuft(): BufferGeometry {
  const b = new GeoBuilder();
  const blades = 7;
  const rand = mulberry32(77);
  const tris: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rand() * 0.6;
    const lean = 0.08 + rand() * 0.16;
    const h = 0.22 + rand() * 0.3;
    const w = 0.025 + rand() * 0.015;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa * w;
    const pz = ca * w;
    const ox = ca * 0.06;
    const oz = sa * 0.06;
    tris.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, ox + ca * lean, h, oz + sa * lean);
  }
  // Vertex colour is a brightness ramp; the instance colour carries the hue.
  b.addTriangles(tris, (p) => {
    const t = Math.min(1, p.y / 0.5);
    const v = 0.85 + 0.35 * t;
    return [v, v, v];
  }, [0, 1, 0], (p) => p.y / 0.5);
  return b.build();
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);

export class Grass {
  readonly mesh: InstancedMesh;
  private handle: StylisedMaterialHandle;
  private cache = new Map<string, Tile>();
  private lastKey = '';
  private dryColor: RGB;
  private greenColor: RGB;

  constructor(private fields: WorldFields) {
    const g = config.grass;
    this.handle = createStylisedMaterial({ wind: true, doubleSided: true, noFlip: true, lod: { near: null, far: g.radius - (g.radius - g.fadeStart) / 2, fade: g.radius - g.fadeStart } });
    this.handle.windScale.value = g.sway;
    this.mesh = new InstancedMesh(buildTuft(), this.handle.material, g.maxInstances);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'grass';
    this.mesh.setColorAt(0, new Color(1, 1, 1));
    this.dryColor = fields.pal.tuftDry;
    this.greenColor = fields.pal.tuftGreen;
  }

  private buildTile(tx: number, tz: number): Tile {
    const g = config.grass;
    const f = this.fields;
    const s = f.sampler;
    const n = Math.round(TILE / g.cell);
    const mats: number[] = [];
    const cols: number[] = [];
    const ground: RGB = [0, 0, 0];
    const nrm: [number, number, number] = [0, 1, 0];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const r = mulberry32(hash2(tx * n + i, tz * n + j, 4242));
        const x = tx * TILE + (i + r()) * g.cell;
        const z = tz * TILE + (j + r()) * g.cell;
        if (!f.isPlayable(x, z)) continue;
        const forest = f.forestDensity(x, z);
        const meadow = 1 - smoothstep(0.1, 0.7, forest) * 0.8;
        if (r() > meadow * 0.95) continue;
        const trail = s.trailWeight(x, z);
        if (trail > 0.35) continue;
        const h = s.height(x, z);
        if (s.waterLevel !== null && h < s.waterLevel + 0.15) continue;
        s.normal(x, z, 1, nrm);
        if (nrm[1] < 0.8) continue;
        const scale = (0.7 + r() * 0.8) * g.height * (1 - trail);
        _q.setFromAxisAngle(_up, r() * Math.PI * 2);
        _m.compose(_p.set(x, h - 0.05, z), _q, _s.set(scale, scale * (0.8 + r() * 0.5), scale));
        mats.push(..._m.elements);
        f.groundColor(x, z, h, nrm[1], ground);
        const k = r();
        const tuft = k < 0.5 ? this.dryColor : this.greenColor;
        const mix = 0.2 + r() * 0.35;
        cols.push(
          ground[0] + (tuft[0] - ground[0]) * mix,
          ground[1] + (tuft[1] - ground[1]) * mix,
          ground[2] + (tuft[2] - ground[2]) * mix,
        );
      }
    }
    return { matrices: new Float32Array(mats), colors: new Float32Array(cols), count: cols.length / 3 };
  }

  update(cam: Vector3): void {
    const g = config.grass;
    this.mesh.visible = g.enabled;
    if (!g.enabled) return;
    const ctx = Math.floor(cam.x / TILE);
    const ctz = Math.floor(cam.z / TILE);
    const key = `${ctx},${ctz},${g.radius},${g.cell},${g.height}`;
    if (key === this.lastKey) return;
    if (!this.lastKey.endsWith(`${g.radius},${g.cell},${g.height}`)) this.cache.clear();
    this.lastKey = key;
    const reach = Math.ceil(g.radius / TILE);
    const im = this.mesh.instanceMatrix.array as Float32Array;
    const ic = this.mesh.instanceColor!.array as Float32Array;
    let count = 0;
    const live = new Set<string>();
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dz = -reach; dz <= reach; dz++) {
        const tx = ctx + dx;
        const tz = ctz + dz;
        const nx = Math.max(tx * TILE - cam.x, 0, cam.x - (tx + 1) * TILE);
        const nz = Math.max(tz * TILE - cam.z, 0, cam.z - (tz + 1) * TILE);
        if (Math.hypot(nx, nz) > g.radius) continue;
        const k = `${tx},${tz}`;
        live.add(k);
        let tile = this.cache.get(k);
        if (!tile) this.cache.set(k, (tile = this.buildTile(tx, tz)));
        const take = Math.min(tile.count, g.maxInstances - count);
        im.set(tile.matrices.subarray(0, take * 16), count * 16);
        ic.set(tile.colors.subarray(0, take * 3), count * 3);
        count += take;
      }
    }
    // Drop far tiles from the cache.
    if (this.cache.size > live.size * 3) for (const k of this.cache.keys()) if (!live.has(k)) this.cache.delete(k);
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  syncConfig(): void {
    const g = config.grass;
    this.handle.lod.set(-1, g.radius - (g.radius - g.fadeStart) / 2, Math.max(1, g.radius - g.fadeStart), 0);
    this.handle.windScale.value = g.sway;
    this.lastKey = '';
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.handle.material.dispose();
    this.handle.depth.dispose();
  }
}
