/**
 * Level dressing: deterministic placement of kit models from level data.
 * Areas scatter clusters (a clump of grass, a stand of oaks, a rock pile);
 * path dressing lines a trail with stepping stones or flowers. Pure: no
 * Three.js. The caller supplies ground rules (slope, trails, water) through
 * `DressingEnv` and turns items into meshes.
 */
import type { DressingArea, DressingLayer, PathDressing, Vec2 } from './levelTypes';
import { resolveModels } from './kit/manifest';
import { mulberry32 } from './noise';
import { pickWeighted } from './scatter';

export interface DressingItem {
  model: string;
  x: number;
  z: number;
  rotY: number;
  scale: number;
  /** Brightness multiplier. */
  tint: number;
  /** Small lean (radians) about X and Z. */
  tiltX: number;
  tiltZ: number;
  /** Metres pushed into the ground (already scaled). */
  sink: number;
}

export interface GroundRules {
  /** Extra clearance from trail edges; negative allows the trail itself. */
  pathMargin: number;
  /** 0 = flat, 1 = vertical. */
  maxSlope: number;
}

export interface DressingEnv {
  accept(x: number, z: number, rules: GroundRules): boolean;
}

/** Cluster-centre attempts per requested cluster before giving up. */
const CENTRE_TRIES = 12;
/** Item attempts per requested item. */
const ITEM_TRIES = 4;

function rulesOf(l: { pathMargin?: number; maxSlope?: number }): GroundRules {
  return { pathMargin: l.pathMargin ?? 0.5, maxSlope: l.maxSlope ?? 0.6 };
}

function makeItem(model: string, x: number, z: number, scale: number, rand: () => number, tintJitter: number, tilt: number, sink: number): DressingItem {
  return {
    model,
    x,
    z,
    rotY: rand() * Math.PI * 2,
    scale,
    tint: 1 + (rand() - 0.5) * 2 * tintJitter,
    tiltX: (rand() - 0.5) * 2 * tilt,
    tiltZ: (rand() - 0.5) * 2 * tilt,
    sink: sink * scale,
  };
}

function pickModel(weights: Record<string, number>, rand: () => number): string[] {
  const set = pickWeighted(weights, rand());
  return set ? resolveModels(set) : [];
}

function dressLayer(area: DressingArea, layer: DressingLayer, li: number, env: DressingEnv, tintJitter: number, out: DressingItem[]): void {
  const rand = mulberry32((area.seed * 7919 + li * 104729) >>> 0);
  const rules = rulesOf(layer);
  const [ringIn, ringOut] = layer.ring ?? [0, 1];
  const placed: DressingItem[] = [];
  const spacing2 = (layer.spacing ?? 0) ** 2;
  const farEnough = (x: number, z: number) => spacing2 <= 0 || placed.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 >= spacing2);

  for (let c = 0; c < layer.clusters; c++) {
    // Centre: uniform over the ring's area.
    let cx = 0, cz = 0, ok = false;
    for (let t = 0; t < CENTRE_TRIES && !ok; t++) {
      const a = rand() * Math.PI * 2;
      const r = area.radius * Math.sqrt(ringIn * ringIn + rand() * (ringOut * ringOut - ringIn * ringIn));
      cx = area.center[0] + Math.cos(a) * r;
      cz = area.center[1] + Math.sin(a) * r;
      ok = env.accept(cx, cz, rules);
    }
    if (!ok) continue;
    const members = pickModel(layer.models, rand);
    if (members.length === 0) continue;
    const [nMin, nMax] = layer.perCluster;
    const n = nMin + Math.floor(rand() * (nMax - nMin + 1));
    for (let i = 0; i < n; i++) {
      for (let t = 0; t < ITEM_TRIES; t++) {
        const a = rand() * Math.PI * 2;
        const r = layer.spread * Math.sqrt(rand());
        const x = cx + Math.cos(a) * r;
        const z = cz + Math.sin(a) * r;
        if (!env.accept(x, z, rules) || !farEnough(x, z)) continue;
        const model = members[Math.floor(rand() * members.length)];
        // Smaller towards the cluster edge: clumps read as mounds, not grids.
        const edge = 1 - 0.35 * (r / Math.max(layer.spread, 1e-6));
        const scale = (layer.scale[0] + rand() * (layer.scale[1] - layer.scale[0])) * edge;
        const item = makeItem(model, x, z, scale, rand, tintJitter, layer.tilt ?? 0, layer.sink ?? 0);
        placed.push(item);
        out.push(item);
        break;
      }
    }
  }
}

/** Scatter every layer of an area. */
export function dressArea(area: DressingArea, env: DressingEnv, tintJitter: number): DressingItem[] {
  const out: DressingItem[] = [];
  area.layers.forEach((layer, i) => dressLayer(area, layer, i, env, tintJitter, out));
  return out;
}

/**
 * Line a path (centreline already resampled) between fractions `from` and
 * `to` of its length. Items alternate sides unless `sides` says otherwise.
 */
export function dressPath(pd: PathDressing, points: Vec2[], env: DressingEnv, tintJitter: number): DressingItem[] {
  const out: DressingItem[] = [];
  if (points.length < 2) return out;
  const rand = mulberry32((pd.seed * 15485863) >>> 0);
  const rules = rulesOf({ pathMargin: pd.pathMargin ?? -100, maxSlope: pd.maxSlope });
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const total = cum[cum.length - 1];
  const end = total * pd.to;
  const jitter = pd.jitter ?? 0.25;
  const sides = pd.sides ?? 'both';
  let seg = 0;
  let flip = rand() < 0.5 ? 1 : -1;
  for (let s = total * pd.from; s <= end; s += pd.spacing * (1 + (rand() - 0.5) * 2 * jitter)) {
    while (seg < cum.length - 2 && cum[seg + 1] < s) seg++;
    const len = cum[seg + 1] - cum[seg] || 1e-6;
    const t = (s - cum[seg]) / len;
    const [ax, az] = points[seg];
    const [bx, bz] = points[seg + 1];
    const dx = (bx - ax) / len;
    const dz = (bz - az) / len;
    if (pd.chance !== undefined && rand() > pd.chance) continue;
    const side = sides === 'center' ? (rand() < 0.5 ? -1 : 1) : sides === 'left' ? 1 : sides === 'right' ? -1 : (flip = -flip);
    const off = side * (pd.offset[0] + rand() * (pd.offset[1] - pd.offset[0]));
    // Left of travel is (-dz, dx).
    const x = ax + dx * len * t - dz * off;
    const z = az + dz * len * t + dx * off;
    if (!env.accept(x, z, rules)) continue;
    const members = pickModel(pd.models, rand);
    if (members.length === 0) continue;
    const model = members[Math.floor(rand() * members.length)];
    const scale = pd.scale[0] + rand() * (pd.scale[1] - pd.scale[0]);
    out.push(makeItem(model, x, z, scale, rand, tintJitter, 0, pd.sink ?? 0));
  }
  return out;
}
