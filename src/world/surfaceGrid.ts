/**
 * Upward-facing triangles in a grid of square cells, for "how high is the
 * built surface here" (pure: no Three.js). Roads.ts fills one with its asphalt,
 * curb and sidewalk tops so props stand on the sidewalk rather than on the
 * ground under it.
 */
type P3 = readonly [number, number, number];

export class SurfaceGrid {
  private cells = new Map<string, number[]>();
  /** Triangles as 9 numbers each (x, y, z per vertex). */
  private tris: number[] = [];

  constructor(private readonly cell: number) {}

  private key(i: number, j: number): string {
    return `${i},${j}`;
  }

  add(a: P3, b: P3, c: P3): void {
    const t = this.tris.length / 9;
    this.tris.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    const k = this.cell;
    const i0 = Math.floor(Math.min(a[0], b[0], c[0]) / k), i1 = Math.floor(Math.max(a[0], b[0], c[0]) / k);
    const j0 = Math.floor(Math.min(a[2], b[2], c[2]) / k), j1 = Math.floor(Math.max(a[2], b[2], c[2]) / k);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const key = this.key(i, j);
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(t);
      }
  }

  /** The highest surface over (x, z), or null where there is none. */
  heightAt(x: number, z: number): number | null {
    const list = this.cells.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell)));
    if (!list) return null;
    let best: number | null = null;
    const T = this.tris;
    for (const t of list) {
      const o = t * 9;
      const ax = T[o], ay = T[o + 1], az = T[o + 2];
      const bx = T[o + 3], by = T[o + 4], bz = T[o + 5];
      const cx = T[o + 6], cy = T[o + 7], cz = T[o + 8];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-12) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      const w = 1 - u - v;
      const e = -1e-6;
      if (u < e || v < e || w < e) continue;
      const y = u * ay + v * by + w * cy;
      if (best === null || y > best) best = y;
    }
    return best;
  }
}
