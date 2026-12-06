/**
 * Streams square tiles of cached scatter around a moving point, building the
 * missing ones nearest-first within a per-frame time budget, so crossing a
 * tile (or flying fast) never builds a whole row of tiles in one frame. Pure:
 * no Three.js. Used by Grass and GroundCover.
 */

export interface TileStreamOptions<T> {
  /** Tile edge (m). */
  tile: number;
  /** Builds one tile's content (deterministic). */
  build: (tx: number, tz: number) => T;
  /** Clock in ms (performance.now in the browser). */
  now?: () => number;
}

interface Want {
  key: string;
  tx: number;
  tz: number;
  d: number;
}

export class TileStream<T> {
  private cache = new Map<string, T>();
  private wanted: Want[] = [];
  private centreKey = '';
  private readonly tile: number;
  private readonly build: (tx: number, tz: number) => T;
  private readonly now: () => number;

  constructor(o: TileStreamOptions<T>) {
    this.tile = o.tile;
    this.build = o.build;
    this.now = o.now ?? (() => performance.now());
  }

  /**
   * Move to (x, z) with this radius and build missing tiles for up to
   * `budgetMs` (at least one tile per call when any is missing). Returns true
   * when the set of ready tiles in range changed, so the caller refills its
   * instances.
   */
  update(x: number, z: number, radius: number, budgetMs: number): boolean {
    const t = this.tile;
    const ctx = Math.floor(x / t);
    const ctz = Math.floor(z / t);
    const key = `${ctx},${ctz},${radius}`;
    let changed = false;
    if (key !== this.centreKey) {
      this.centreKey = key;
      changed = true;
      const reach = Math.ceil(radius / t);
      const wanted: Want[] = [];
      for (let dx = -reach; dx <= reach; dx++)
        for (let dz = -reach; dz <= reach; dz++) {
          const tx = ctx + dx;
          const tz = ctz + dz;
          const nx = Math.max(tx * t - x, 0, x - (tx + 1) * t);
          const nz = Math.max(tz * t - z, 0, z - (tz + 1) * t);
          const d = Math.hypot(nx, nz);
          if (d <= radius) wanted.push({ key: `${tx},${tz}`, tx, tz, d });
        }
      wanted.sort((a, b) => a.d - b.d);
      this.wanted = wanted;
      // Forget tiles well out of range.
      if (this.cache.size > wanted.length * 3) {
        const live = new Set(wanted.map((w) => w.key));
        for (const k of this.cache.keys()) if (!live.has(k)) this.cache.delete(k);
      }
    }
    const start = this.now();
    let built = 0;
    for (const w of this.wanted) {
      if (this.cache.has(w.key)) continue;
      if (built > 0 && this.now() - start >= budgetMs) break;
      this.cache.set(w.key, this.build(w.tx, w.tz));
      built++;
      changed = true;
    }
    return changed;
  }

  /** Built tiles in range, nearest first. */
  ready(): T[] {
    const out: T[] = [];
    for (const w of this.wanted) {
      const tile = this.cache.get(w.key);
      if (tile) out.push(tile);
    }
    return out;
  }

  /** Tiles in range still waiting to be built. */
  get pending(): number {
    let n = 0;
    for (const w of this.wanted) if (!this.cache.has(w.key)) n++;
    return n;
  }

  /** Drop everything (settings changed). */
  clear(): void {
    this.cache.clear();
    this.wanted = [];
    this.centreKey = '';
  }
}
