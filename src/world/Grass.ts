/**
 * Grass tufts near the camera: deterministic per-tile scatter (cached), one
 * InstancedMesh refilled as tiles stream in (nearest first, a few ms per
 * frame: tileStream.ts), dither-faded at the edge of the radius. Tufts take the ground colour so they blend into it.
 */
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three';
import { config } from '../config';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import type { RGB } from '../art/color';
import type { WorldFields } from './fields';
import { hash2, mulberry32, smoothstep } from './noise';
import { GeoBuilder } from './props/geomKit';
import { TileStream } from './tileStream';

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
  private tiles: TileStream<Tile>;
  private configKey = '';
  private dryColor: RGB;
  private greenColor: RGB;

  constructor(private fields: WorldFields) {
    const g = config.grass;
    this.handle = createStylisedMaterial({ wind: true, doubleSided: true, noFlip: true, burn: 'plant', lod: { near: null, far: g.radius - (g.radius - g.fadeStart) / 2, fade: g.radius - g.fadeStart } });
    this.handle.windScale.value = g.sway;
    this.mesh = new InstancedMesh(buildTuft(), this.handle.material, g.maxInstances);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'grass';
    this.mesh.setColorAt(0, new Color(1, 1, 1));
    this.dryColor = fields.pal.tuftDry;
    this.greenColor = fields.pal.tuftGreen;
    this.tiles = new TileStream({ tile: TILE, build: (tx, tz) => this.buildTile(tx, tz) });
  }

  private buildTile(tx: number, tz: number): Tile {
    const g = config.grass;
    const f = this.fields;
    const s = f.sampler;
    const n = Math.round(TILE / g.cell);
    const mats: number[] = [];
    const cols: number[] = [];
    const { colorGrid: grid, gridN } = this.colourGrid(tx, tz);
    const step = TILE / gridN;
    const road = config.roads;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const r = mulberry32(hash2(tx * n + i, tz * n + j, 4242));
        const x = tx * TILE + (i + r()) * g.cell;
        const z = tz * TILE + (j + r()) * g.cell;
        if (!f.isWalkable(x, z)) continue;
        const forest = f.forestDensity(x, z);
        const meadow = 1 - smoothstep(0.1, 0.7, forest) * 0.8;
        if (r() > meadow * 0.95) continue;
        const trail = s.trailWeight(x, z);
        if (trail > 0.35) continue;
        if (s.pavedEdgeDistance(x, z, road.shoulderWidth) < road.plantGap) continue;
        const h = s.height(x, z);
        if (s.waterLevel !== null && h < s.waterLevel + 0.15) continue;
        if (r() < s.lakebed(x, z) * g.lakebedBare) continue;
        // Slope and ground colour from the tile's coarse grid (bilinear), like the terrain's own vertex colours.
        const gx = Math.min(gridN - 1e-6, (x - tx * TILE) / step);
        const gz = Math.min(gridN - 1e-6, (z - tz * TILE) / step);
        const ix = Math.floor(gx), iz = Math.floor(gz);
        const fx = gx - ix, fz = gz - iz;
        const a = (iz * (gridN + 1) + ix) * 4;
        const b = a + 4, c = a + (gridN + 1) * 4, d = c + 4;
        const lerp4 = (k: number) => (grid[a + k] * (1 - fx) + grid[b + k] * fx) * (1 - fz) + (grid[c + k] * (1 - fx) + grid[d + k] * fx) * fz;
        // Steep ground: tufts thin out from g.slopeThin and stop at g.maxSlope (lerp4(3) is the normal's up component).
        const slope = 1 - lerp4(3);
        if (slope > g.maxSlope || (slope > g.slopeThin && r() < (slope - g.slopeThin) / (g.maxSlope - g.slopeThin))) continue;
        const scale = (0.7 + r() * 0.8) * g.height * (1 - trail);
        _q.setFromAxisAngle(_up, r() * Math.PI * 2);
        _m.compose(_p.set(x, h - 0.05, z), _q, _s.set(scale, scale * (0.8 + r() * 0.5), scale));
        mats.push(..._m.elements);
        const k = r();
        const tuft = k < 0.5 ? this.dryColor : this.greenColor;
        const mix = 0.2 + r() * 0.35;
        for (let q = 0; q < 3; q++) {
          const gc = lerp4(q);
          cols.push(gc + (tuft[q] - gc) * mix);
        }
      }
    }
    return { matrices: new Float32Array(mats), colors: new Float32Array(cols), count: cols.length / 3 };
  }

  /** Ground colour (rgb) and normal-up per node of a coarse grid over the tile (grass.colorStep). */
  private colourGrid(tx: number, tz: number): { colorGrid: Float32Array; gridN: number } {
    const f = this.fields;
    const s = f.sampler;
    const gridN = Math.max(1, Math.round(TILE / config.grass.colorStep));
    const step = TILE / gridN;
    const out = new Float32Array((gridN + 1) * (gridN + 1) * 4);
    const col: RGB = [0, 0, 0];
    const nrm: [number, number, number] = [0, 1, 0];
    for (let j = 0; j <= gridN; j++)
      for (let i = 0; i <= gridN; i++) {
        const x = tx * TILE + i * step;
        const z = tz * TILE + j * step;
        const h = s.height(x, z);
        s.normal(x, z, 1, nrm);
        f.groundColor(x, z, h, nrm[1], col);
        out.set([col[0], col[1], col[2], nrm[1]], (j * (gridN + 1) + i) * 4);
      }
    return { colorGrid: out, gridN };
  }

  update(cam: Vector3): void {
    const g = config.grass;
    this.mesh.visible = g.enabled;
    if (!g.enabled) return;
    const key = `${g.radius},${g.cell},${g.height}`;
    if (key !== this.configKey) {
      this.configKey = key;
      this.tiles.clear();
    }
    // Too high to see any tufts (free fly): keep what is there, build nothing.
    if (cam.y - this.fields.sampler.height(cam.x, cam.z) > g.radius) return;
    if (!this.tiles.update(cam.x, cam.z, g.radius, g.buildBudgetMs)) return;
    const im = this.mesh.instanceMatrix.array as Float32Array;
    const ic = this.mesh.instanceColor!.array as Float32Array;
    let count = 0;
    for (const tile of this.tiles.ready()) {
      const take = Math.min(tile.count, g.maxInstances - count);
      im.set(tile.matrices.subarray(0, take * 16), count * 16);
      ic.set(tile.colors.subarray(0, take * 3), count * 3);
      count += take;
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  syncConfig(): void {
    const g = config.grass;
    this.handle.lod.set(-1, g.radius - (g.radius - g.fadeStart) / 2, Math.max(1, g.radius - g.fadeStart), 0);
    this.handle.windScale.value = g.sway;
    this.configKey = '';
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.handle.material.dispose();
    this.handle.depth.dispose();
  }
}
