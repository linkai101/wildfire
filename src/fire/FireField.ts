/**
 * A grid of fire state over a rectangle of the world: per cell, heat (open
 * flame and embers, 0..1), char (burn scar, 0..1), suppression (0..1, how
 * much has been put out) and steam (seconds left, where fire was put out).
 *
 * Areas (fireTypes.ts) are rasterised into target values with a ragged edge,
 * a scorch ring and patchy coverage; state changes ease in over a transition,
 * optionally sweeping out from a point. Nothing spreads by itself: the stage
 * decides what burns.
 *
 * The game keeps two: a fine one over the loaded map's square (drawn up
 * close, and where the player can put fires out) and a coarse one over the
 * whole world (fires seen from other maps).
 *
 * Pure: no Three.js.
 */
import { Noise2D, hash2, smoothstep } from '../world/noise';
import type { FireArea } from './fireTypes';
import { shapeBounds, shapeDistance, type Bounds } from './fireShape';

export interface FireFieldOptions {
  /** Cell edge (m). */
  cell: number;
  edgeNoise: number;
  edgeNoiseScale: number;
  fringe: number;
  patchScale: number;
  defaultIntensity: number;
  char: Record<string, number>;
  smoulderHeat: number;
  outHeat: number;
  transitionJitter: number;
  steamSeconds: number;
  seed: number;
}

export interface ApplyOptions {
  /** Seconds for changed cells to reach their new values (0 = at once). */
  transition?: number;
  /** Areas that changed: their `spreadFrom` sweeps the transition out from a point, and burning ones relight (suppression cleared). */
  changed?: ReadonlySet<string>;
  /** Clear all suppression and steam (a new scene). */
  reset?: boolean;
}

export interface SuppressResult {
  /** Cells whose fire was reduced. */
  affected: number;
  /** Burning cells in reach that cannot be put out (not extinguishable). */
  blocked: number;
  /** Cells that went out. */
  cellsOut: number;
  /** Areas that went out completely with this call. */
  areasOut: string[];
}

export interface FireHit {
  x: number;
  z: number;
  distance: number;
  heat: number;
  area: string | null;
  suppressible: boolean;
}

export interface AreaStats {
  id: string;
  /** Heat-weighted centre. */
  x: number;
  z: number;
  /** Sum of heat × cell area (m²): how much is burning. */
  heat: number;
  /** Hottest cell. */
  maxHeat: number;
  /** Burning cells. */
  cells: number;
}

const NONE = -1;

export class FireField {
  readonly nx: number;
  readonly nz: number;
  readonly cell: number;
  readonly x0: number;
  readonly z0: number;
  /** Effective heat (after suppression), 0..1. */
  readonly heat: Float32Array;
  /** Char, 0..1. */
  readonly burn: Float32Array;
  /** Suppression, 0..1. */
  readonly supp: Float32Array;
  /** Seconds of steam left. */
  readonly steam: Float32Array;
  /** Index into `areas` of the area that owns each cell (hottest, else most burned), or -1. */
  readonly owner: Int16Array;
  /** Seconds since creation. */
  time = 0;
  /** Bumped whenever heat or char change (renderers re-upload on change). */
  version = 0;

  private rawHeat: Float32Array;
  private tHeat: Float32Array;
  private tBurn: Float32Array;
  private fHeat: Float32Array;
  private fBurn: Float32Array;
  private tStart: Float32Array;
  private tDur: Float32Array;
  private moving: number[] = [];
  private steaming = new Set<number>();
  private areas: FireArea[] = [];
  private areaCells: number[][] = [];
  private outAreas = new Set<string>();
  private edgeNoise: Noise2D;
  private patchNoise: Noise2D;
  private heatVar: Noise2D;

  constructor(
    rect: Bounds,
    private o: FireFieldOptions,
  ) {
    this.cell = o.cell;
    this.x0 = rect.minX;
    this.z0 = rect.minZ;
    this.nx = Math.max(1, Math.ceil((rect.maxX - rect.minX) / o.cell));
    this.nz = Math.max(1, Math.ceil((rect.maxZ - rect.minZ) / o.cell));
    const n = this.nx * this.nz;
    this.heat = new Float32Array(n);
    this.burn = new Float32Array(n);
    this.supp = new Float32Array(n);
    this.steam = new Float32Array(n);
    this.owner = new Int16Array(n).fill(NONE);
    this.rawHeat = new Float32Array(n);
    this.tHeat = new Float32Array(n);
    this.tBurn = new Float32Array(n);
    this.fHeat = new Float32Array(n);
    this.fBurn = new Float32Array(n);
    this.tStart = new Float32Array(n);
    this.tDur = new Float32Array(n).fill(-1);
    this.edgeNoise = new Noise2D(o.seed);
    this.patchNoise = new Noise2D(o.seed + 1);
    this.heatVar = new Noise2D(o.seed + 2);
  }

  /** The rectangle covered (whole cells). */
  get bounds(): Bounds {
    return { minX: this.x0, minZ: this.z0, maxX: this.x0 + this.nx * this.cell, maxZ: this.z0 + this.nz * this.cell };
  }

  /** True while any cell is still easing toward its target, or steaming. */
  get busy(): boolean {
    return this.moving.length > 0 || this.steaming.size > 0;
  }

  /** Cell index at (x, z), or -1 outside. */
  index(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / this.cell);
    const j = Math.floor((z - this.z0) / this.cell);
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? NONE : j * this.nx + i;
  }

  cellX(i: number): number {
    return this.x0 + ((i % this.nx) + 0.5) * this.cell;
  }

  cellZ(i: number): number {
    return this.z0 + (Math.floor(i / this.nx) + 0.5) * this.cell;
  }

  /**
   * Set the areas (the whole list; areas left out stop burning). Cells whose
   * values change ease to them over `transition` seconds.
   */
  setAreas(areas: FireArea[], opts: ApplyOptions = {}): void {
    const o = this.o;
    const n = this.nx * this.nz;
    const nH = new Float32Array(n);
    const nB = new Float32Array(n);
    const own = new Int16Array(n).fill(NONE);
    const ownHeat = new Float32Array(n);
    this.areas = areas.map((a) => ({ ...a }));
    this.areaCells = areas.map(() => []);
    if (opts.reset) {
      this.supp.fill(0);
      this.steam.fill(0);
      this.steaming.clear();
      this.outAreas.clear();
    }
    const field = this.bounds;
    areas.forEach((a, ai) => {
      const edge = a.edge ?? o.edgeNoise;
      const fringe = a.fringe ?? o.fringe;
      const b = shapeBounds(a.shape, edge + fringe + this.cell);
      if (b.maxX < field.minX || b.minX > field.maxX || b.maxZ < field.minZ || b.minZ > field.maxZ) return;
      const i0 = Math.max(0, Math.floor((b.minX - this.x0) / this.cell));
      const i1 = Math.min(this.nx - 1, Math.floor((b.maxX - this.x0) / this.cell));
      const j0 = Math.max(0, Math.floor((b.minZ - this.z0) / this.cell));
      const j1 = Math.min(this.nz - 1, Math.floor((b.maxZ - this.z0) / this.cell));
      const intensity = a.intensity ?? o.defaultIntensity;
      const coverage = a.coverage ?? 1;
      const charIn = o.char[a.state] ?? 1;
      const charFringe = Math.min(charIn, o.char.scorched ?? 0.3);
      const half = this.cell * 0.5;
      for (let j = j0; j <= j1; j++) {
        const z = this.z0 + (j + 0.5) * this.cell;
        for (let i = i0; i <= i1; i++) {
          const x = this.x0 + (i + 0.5) * this.cell;
          const d = shapeDistance(a.shape, x, z) + edge * this.edgeNoise.fbm(x * o.edgeNoiseScale, z * o.edgeNoiseScale, 3);
          const w = smoothstep(half, -half, d);
          const f = d > 0 && fringe > 0 ? Math.max(0, 1 - d / fringe) ** 1.5 : 0;
          if (w <= 0 && f <= 0) continue;
          let heat = 0;
          let char = charIn;
          const v = 0.5 + 0.5 * this.heatVar.noise(x * 0.11, z * 0.11);
          if (a.state === 'burning') {
            heat = intensity * (0.65 + 0.35 * v);
            if (coverage < 1) {
              const p = 0.5 + 0.5 * this.patchNoise.fbm(x * o.patchScale, z * o.patchScale, 3);
              const alight = smoothstep(coverage + 0.06, coverage - 0.06, p);
              // Patches the fire has passed through: char and embers.
              heat = heat * alight + intensity * o.smoulderHeat * v * (1 - alight);
              char = charIn + (1 - charIn) * (1 - alight);
            }
          } else if (a.state === 'smouldering') {
            heat = intensity * o.smoulderHeat * (0.3 + 0.7 * v);
          }
          const k = j * this.nx + i;
          const h = heat * w;
          const c = Math.max(char * w, charFringe * f);
          if (c > nB[k]) nB[k] = c;
          if (h > nH[k]) nH[k] = h;
          if (h > ownHeat[k] || (own[k] === NONE && w > 0.5)) {
            own[k] = ai;
            ownHeat[k] = h;
          }
        }
      }
    });

    const tr = Math.max(0, opts.transition ?? 0);
    const changed = opts.changed;
    // Relight burning areas that changed: their cells lose earlier suppression.
    if (changed) {
      for (let k = 0; k < n; k++) {
        const a = own[k] === NONE ? null : areas[own[k]];
        if (a && a.state === 'burning' && changed.has(a.id) && this.supp[k] > 0) {
          this.supp[k] = 0;
          this.outAreas.delete(a.id);
        }
      }
    }
    // Area reach for spread reveals.
    const reach = areas.map((a) => {
      if (!a.spreadFrom) return 0;
      const b = shapeBounds(a.shape);
      const [sx, sz] = a.spreadFrom;
      return Math.max(Math.hypot(b.minX - sx, b.minZ - sz), Math.hypot(b.maxX - sx, b.minZ - sz), Math.hypot(b.minX - sx, b.maxZ - sz), Math.hypot(b.maxX - sx, b.maxZ - sz), 1);
    });
    const moving: number[] = [];
    for (let k = 0; k < n; k++) {
      this.owner[k] = own[k];
      if (own[k] !== NONE && nH[k] > 0) this.areaCells[own[k]].push(k);
      const same = nH[k] === this.tHeat[k] && nB[k] === this.tBurn[k];
      this.tHeat[k] = nH[k];
      this.tBurn[k] = nB[k];
      if (same) {
        if (this.tDur[k] >= 0) moving.push(k);
        continue;
      }
      if (tr <= 0) {
        this.rawHeat[k] = nH[k];
        this.burn[k] = nB[k];
        this.tDur[k] = -1;
        continue;
      }
      const a = own[k] === NONE ? null : areas[own[k]];
      let delay: number;
      let dur: number;
      if (a?.spreadFrom && (!changed || changed.has(a.id))) {
        const x = this.cellX(k), z = this.cellZ(k);
        const t = Math.min(1, Math.hypot(x - a.spreadFrom[0], z - a.spreadFrom[1]) / reach[own[k]]);
        delay = tr * 0.8 * t;
        dur = tr * 0.2;
      } else {
        const r = (hash2(k % this.nx, Math.floor(k / this.nx), this.o.seed) / 4294967296) * this.o.transitionJitter;
        delay = tr * r;
        dur = tr * (1 - r);
      }
      this.fHeat[k] = this.rawHeat[k];
      this.fBurn[k] = this.burn[k];
      this.tStart[k] = this.time + delay;
      this.tDur[k] = Math.max(dur, 1e-3);
      moving.push(k);
    }
    this.moving = moving;
    for (let k = 0; k < n; k++) this.heat[k] = this.rawHeat[k] * (1 - this.supp[k]);
    this.version++;
  }

  /** Advance transitions and steam. Returns true if anything changed. */
  update(dt: number): boolean {
    this.time += dt;
    let changed = false;
    if (this.moving.length) {
      const still: number[] = [];
      for (const k of this.moving) {
        if (this.tDur[k] < 0) continue;
        const t = (this.time - this.tStart[k]) / this.tDur[k];
        if (t < 0) {
          still.push(k);
          continue;
        }
        const e = t >= 1 ? 1 : t * t * (3 - 2 * t);
        this.rawHeat[k] = this.fHeat[k] + (this.tHeat[k] - this.fHeat[k]) * e;
        this.burn[k] = this.fBurn[k] + (this.tBurn[k] - this.fBurn[k]) * e;
        this.heat[k] = this.rawHeat[k] * (1 - this.supp[k]);
        if (t >= 1) this.tDur[k] = -1;
        else still.push(k);
        changed = true;
      }
      this.moving = still;
    }
    if (this.steaming.size) {
      for (const k of this.steaming) {
        this.steam[k] = Math.max(0, this.steam[k] - dt);
        if (this.steam[k] === 0) this.steaming.delete(k);
      }
      changed = true;
    }
    if (changed) this.version++;
    return changed;
  }

  /**
   * Put fire out around (x, z): each burning cell the circle of `radius`
   * reaches loses `amount` (less toward the edge, divided by the area's
   * resistance). Only areas marked extinguishable respond. Cells about to
   * ignite in reach are wetted too, so a wet line holds.
   */
  extinguish(x: number, z: number, radius: number, amount: number): SuppressResult {
    const res: SuppressResult = { affected: 0, blocked: 0, cellsOut: 0, areasOut: [] };
    if (radius <= 0 || amount <= 0) return res;
    // A cell counts when any of it is in reach (its centre may be just outside).
    const halfDiag = this.cell * Math.SQRT1_2;
    const reach = radius + halfDiag;
    const i0 = Math.max(0, Math.floor((x - reach - this.x0) / this.cell));
    const i1 = Math.min(this.nx - 1, Math.floor((x + reach - this.x0) / this.cell));
    const j0 = Math.max(0, Math.floor((z - reach - this.z0) / this.cell));
    const j1 = Math.min(this.nz - 1, Math.floor((z + reach - this.z0) / this.cell));
    const touched = new Set<number>();
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * this.nx + i;
        const d = Math.max(0, Math.hypot(this.cellX(k) - x, this.cellZ(k) - z) - halfDiag);
        if (d > radius) continue;
        this.suppressCell(k, amount * (1 - 0.75 * (d / radius)), res, touched);
      }
    this.finishSuppress(res, touched);
    return res;
  }

  /**
   * Put a whole extinguishable area out at once (a crew finished it, a
   * scripted beat). Returns the result; nothing happens to other areas.
   */
  extinguishArea(id: string): SuppressResult {
    const res: SuppressResult = { affected: 0, blocked: 0, cellsOut: 0, areasOut: [] };
    const ai = this.areas.findIndex((a) => a.id === id);
    if (ai < 0) return res;
    const touched = new Set<number>();
    for (let k = 0; k < this.owner.length; k++) if (this.owner[k] === ai) this.suppressCell(k, Infinity, res, touched);
    this.finishSuppress(res, touched);
    return res;
  }

  private suppressCell(k: number, amount: number, res: SuppressResult, touched: Set<number>): void {
    const ai = this.owner[k];
    if (ai === NONE || !(this.heat[k] > 0 || this.tHeat[k] > 0)) return;
    const area = this.areas[ai];
    if (!area.extinguishable) {
      if (this.heat[k] > this.o.outHeat) res.blocked++;
      return;
    }
    const before = this.heat[k];
    this.supp[k] = Math.min(1, this.supp[k] + amount / (area.resistance ?? 1));
    let h = this.rawHeat[k] * (1 - this.supp[k]);
    if (h < this.o.outHeat && this.tHeat[k] * (1 - this.supp[k]) < this.o.outHeat) {
      this.supp[k] = 1;
      h = 0;
      if (before > 0) {
        res.cellsOut++;
        this.steam[k] = this.o.steamSeconds * Math.min(1, 0.4 + before);
        this.steaming.add(k);
      }
    }
    this.heat[k] = h;
    res.affected++;
    touched.add(ai);
  }

  /** Report areas that are now out completely (once each). */
  private finishSuppress(res: SuppressResult, touched: Set<number>): void {
    for (const ai of touched) {
      const a = this.areas[ai];
      if (this.outAreas.has(a.id)) continue;
      if (this.areaCells[ai].every((k) => this.tHeat[k] * (1 - this.supp[k]) < this.o.outHeat && this.heat[k] < this.o.outHeat)) {
        this.outAreas.add(a.id);
        res.areasOut.push(a.id);
      }
    }
    if (res.affected) this.version++;
  }

  heatAt(x: number, z: number): number {
    const k = this.index(x, z);
    return k < 0 ? 0 : this.heat[k];
  }

  burnAt(x: number, z: number): number {
    const k = this.index(x, z);
    return k < 0 ? 0 : this.burn[k];
  }

  /** Id of the area owning (x, z), or null. */
  areaAt(x: number, z: number): string | null {
    const k = this.index(x, z);
    return k < 0 || this.owner[k] === NONE ? null : this.areas[this.owner[k]].id;
  }

  /** Flame height multiplier of the area owning cell `k` (FireArea.flameScale; 1 where none is set). */
  flameScaleOf(k: number): number {
    const ai = this.owner[k];
    return ai === NONE ? 1 : (this.areas[ai].flameScale ?? 1);
  }

  /** There is fire at (x, z) and the player could put it out. */
  canSuppress(x: number, z: number): boolean {
    const k = this.index(x, z);
    return k >= 0 && this.heat[k] > this.o.outHeat && this.owner[k] !== NONE && !!this.areas[this.owner[k]].extinguishable;
  }

  /** The nearest burning cell within `maxDistance` of (x, z), or null. */
  nearestFire(x: number, z: number, maxDistance: number): FireHit | null {
    const r = maxDistance;
    const i0 = Math.max(0, Math.floor((x - r - this.x0) / this.cell));
    const i1 = Math.min(this.nx - 1, Math.floor((x + r - this.x0) / this.cell));
    const j0 = Math.max(0, Math.floor((z - r - this.z0) / this.cell));
    const j1 = Math.min(this.nz - 1, Math.floor((z + r - this.z0) / this.cell));
    let best: FireHit | null = null;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * this.nx + i;
        if (this.heat[k] <= this.o.outHeat) continue;
        const cx = this.cellX(k), cz = this.cellZ(k);
        const d = Math.hypot(cx - x, cz - z);
        if (d > r || (best && d >= best.distance)) continue;
        const ai = this.owner[k];
        best = { x: cx, z: cz, distance: d, heat: this.heat[k], area: ai === NONE ? null : this.areas[ai].id, suppressible: ai !== NONE && !!this.areas[ai].extinguishable };
      }
    return best;
  }

  /** Whether an area has been put out completely (by extinguish). */
  isOut(id: string): boolean {
    return this.outAreas.has(id);
  }

  /**
   * Up to `count` burning cells of an area, spread evenly through it (for
   * several smoke columns over a large fire). Deterministic.
   */
  hotSamples(id: string, count: number): { x: number; z: number; heat: number }[] {
    const ai = this.areas.findIndex((a) => a.id === id);
    if (ai < 0 || count <= 0) return [];
    const hot = this.areaCells[ai].filter((k) => this.heat[k] > this.o.outHeat);
    if (!hot.length) return [];
    // Even spread: farthest-point picks from a strided candidate list.
    const step = Math.max(1, Math.floor(hot.length / (count * 8)));
    const cand = hot.filter((_, i) => i % step === 0);
    const picked: number[] = [cand[Math.floor(cand.length / 2)]];
    const dist = cand.map((k) => Math.hypot(this.cellX(k) - this.cellX(picked[0]), this.cellZ(k) - this.cellZ(picked[0])));
    while (picked.length < Math.min(count, cand.length)) {
      let bi = 0;
      for (let i = 1; i < cand.length; i++) if (dist[i] > dist[bi]) bi = i;
      if (dist[bi] <= 0) break;
      const k = cand[bi];
      picked.push(k);
      for (let i = 0; i < cand.length; i++) dist[i] = Math.min(dist[i], Math.hypot(this.cellX(cand[i]) - this.cellX(k), this.cellZ(cand[i]) - this.cellZ(k)));
    }
    return picked.map((k) => ({ x: this.cellX(k), z: this.cellZ(k), heat: this.heat[k] }));
  }

  /** Per area: how much is burning and where (heat-weighted centre). Areas with no heat here are left out. */
  areaStats(): AreaStats[] {
    const out: AreaStats[] = [];
    const a2 = this.cell * this.cell;
    this.areas.forEach((a, ai) => {
      let sum = 0, sx = 0, sz = 0, max = 0, cells = 0;
      for (const k of this.areaCells[ai]) {
        const h = this.heat[k];
        if (h <= this.o.outHeat) continue;
        sum += h;
        sx += this.cellX(k) * h;
        sz += this.cellZ(k) * h;
        if (h > max) max = h;
        cells++;
      }
      if (sum > 0) out.push({ id: a.id, x: sx / sum, z: sz / sum, heat: sum * a2, maxHeat: max, cells });
    });
    return out;
  }
}
