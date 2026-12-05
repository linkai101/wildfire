/** Deterministic vegetation scatter on a jittered grid. Pure: no Three.js. */
import { hash2, mulberry32 } from './noise';

export interface ScatterInstance {
  species: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  /** Brightness multiplier for per-instance variation. */
  tint: number;
  /** Which geometry variant of the species to use. */
  variant: number;
}

export interface ScatterFields {
  density(x: number, z: number): number;
  species(x: number, z: number): Record<string, number>;
  /** Final say: slope, water, trails, prop clearances. */
  accept(x: number, z: number, species: string): boolean;
  height(x: number, z: number): number;
}

export interface ScatterArea {
  x0: number;
  z0: number;
  size: number;
  cell: number;
  seed: number;
  scaleMin: number;
  scaleMax: number;
  tintJitter: number;
  variants: Record<string, number>;
}

export function pickWeighted(weights: Record<string, number>, r: number): string | null {
  let total = 0;
  for (const k in weights) total += Math.max(0, weights[k]);
  if (total <= 0) return null;
  let acc = r * total;
  for (const k in weights) {
    acc -= Math.max(0, weights[k]);
    if (acc <= 0) return k;
  }
  return Object.keys(weights)[0] ?? null;
}

export function scatterArea(a: ScatterArea, f: ScatterFields): ScatterInstance[] {
  const out: ScatterInstance[] = [];
  const n = Math.max(1, Math.round(a.size / a.cell));
  const cell = a.size / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      // Seed by absolute cell so results do not depend on chunking.
      const cx = Math.floor((a.x0 + i * cell) / cell);
      const cz = Math.floor((a.z0 + j * cell) / cell);
      const rand = mulberry32(hash2(cx, cz, a.seed));
      const x = a.x0 + (i + 0.1 + rand() * 0.8) * cell;
      const z = a.z0 + (j + 0.1 + rand() * 0.8) * cell;
      const roll = rand();
      if (roll >= f.density(x, z)) continue;
      const species = pickWeighted(f.species(x, z), rand());
      if (!species || !f.accept(x, z, species)) continue;
      const variants = a.variants[species] ?? 1;
      out.push({
        species,
        x,
        y: f.height(x, z),
        z,
        rotY: rand() * Math.PI * 2,
        scale: a.scaleMin + (a.scaleMax - a.scaleMin) * Math.pow(rand(), 1.6),
        tint: 1 + (rand() * 2 - 1) * a.tintJitter,
        variant: Math.floor(rand() * variants) % variants,
      });
    }
  }
  return out;
}
