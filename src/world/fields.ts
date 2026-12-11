/**
 * World fields shared by terrain painting and vegetation scatter: forest
 * density from level zones + organic clearings, species mix, and ground
 * colour. Pure: no Three.js.
 */
import type { Config } from '../config';
import type { BiomeDef } from '../art/palette';
import { hexToLinear, type RGB } from '../art/color';
import type { HeightSampler } from './HeightSampler';
import type { LevelZone, Rect, Vec2 } from './levelTypes';
import { inRect, rectPolygon } from './levelTypes';
import { Noise2D, clamp, lerp, smoothstep } from './noise';
import { config } from '../config';
import { habitatAt, type Habitat, type HabitatInputs, type HabitatRules } from './habitat';

import { pointInPolygon, polygonDistance } from './playArea';

export { pointInPolygon };

export type LinearPalette = { [K in keyof BiomeDef['palette']]: RGB };

export class WorldFields {
  readonly pal: LinearPalette;
  private clearNoise: Noise2D;
  private colorNoise: Noise2D;
  private zoneBoxes: Rect[];

  /** The areas' squares (unzoned ground in them is open) and play areas (the finest detail) (worldDef.WorldSite). */
  readonly squares: Rect[];
  readonly playAreas: Vec2[][];
  /** The walkable world: the barrier's rectangle. Grass, ground cover and the near terrain reach all of it. */
  readonly walkable: Rect;
  /**
   * Where the player may walk now: the barrier (`walkable`), unless an
   * activity sets other bounds (World.setBounds). Detail does not follow it.
   */
  bounds: Vec2[];

  /**
   * Wherever a zone lies, it sets the forest, in an area's square or out of it.
   * `site` gives every area's square and play area and the walkable world; `bounds` defaults to the walkable world.
   */
  constructor(
    readonly sampler: HeightSampler,
    readonly zones: LevelZone[],
    readonly biome: BiomeDef,
    readonly veg: Config['vegetation'],
    site: { squares: Rect[]; playAreas: Vec2[][]; walkable: Rect },
    seed: number,
    bounds?: Vec2[],
  ) {
    this.squares = site.squares;
    this.playAreas = site.playAreas;
    this.walkable = site.walkable;
    this.bounds = bounds ?? rectPolygon(site.walkable);
    this.pal = Object.fromEntries(
      Object.entries(biome.palette).map(([k, v]) => [k, hexToLinear(v)]),
    ) as LinearPalette;
    this.clearNoise = new Noise2D(seed + 7);
    this.colorNoise = new Noise2D(seed + 13);
    this.zoneBoxes = zones.map((zn) => ({
      minX: Math.min(...zn.polygon.map((p) => p[0])),
      minZ: Math.min(...zn.polygon.map((p) => p[1])),
      maxX: Math.max(...zn.polygon.map((p) => p[0])),
      maxZ: Math.max(...zn.polygon.map((p) => p[1])),
    }));
  }

  /** Inside some area's square (built in detail; unzoned ground there is open). */
  isPlayable(x: number, z: number): boolean {
    for (const r of this.squares) if (inRect(r, x, z)) return true;
    return false;
  }

  /** Inside the walkable world (the barrier's rectangle). */
  isWalkable(x: number, z: number): boolean {
    return inRect(this.walkable, x, z);
  }

  /** Distance from the nearest area's play area (0 inside one): how much detail a place gets. */
  playDistance(x: number, z: number): number {
    let d = Infinity;
    for (const a of this.playAreas) {
      d = Math.min(d, polygonDistance(a, x, z));
      if (d === 0) break;
    }
    return d;
  }

  /** Distance from the current bounds (0 inside them). */
  boundsDistance(x: number, z: number): number {
    return polygonDistance(this.bounds, x, z);
  }

  /** The zone that owns this point (last listed wins), if any. */
  zoneAt(x: number, z: number): LevelZone | null {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      if (inRect(this.zoneBoxes[i], x, z) && pointInPolygon(x, z, this.zones[i].polygon)) return this.zones[i];
    }
    return null;
  }

  /** 0..1 organic clearing mask (1 = forest allowed). */
  clearing(x: number, z: number): number {
    const v = this.veg;
    const n = this.clearNoise.fbm(x / v.clearingScale, z / v.clearingScale, 3);
    const th = this.biome.groveThreshold ?? v.clearingThreshold * this.biome.clearings;
    return smoothstep(th - v.clearingSoftness, th + v.clearingSoftness, n);
  }

  /** Trees per cell probability, before slope/water/trail rejection. */
  forestDensity(x: number, z: number): number {
    let base: number;
    let open = 1;
    const zone = this.zoneAt(x, z);
    if (zone) {
      base = zone.density;
      open = zone.clearings ?? 1;
    } else {
      // Unzoned playable ground is open; beyond it the biome's outer forest grows.
      base = this.isPlayable(x, z) ? 0 : this.veg.outerDensity;
    }
    return clamp(base * this.biome.density * lerp(1, this.clearing(x, z), open), 0, 1);
  }

  speciesAt(x: number, z: number): Record<string, number> {
    const zone = this.zoneAt(x, z);
    if (!zone && !this.isPlayable(x, z)) return this.biome.outerSpecies;
    return this.remap(zone?.species ?? this.biome.defaultSpecies);
  }

  private remapCache = new Map<Record<string, number>, Record<string, number>>();
  private habitatIn: HabitatInputs = { forest: 0, shore: Infinity, trailEdge: Infinity, relief: 0, aspect: 0, patch: 0.5 };
  private habitatRules: HabitatRules = { forestFrom: 0, forestTo: 1, shoreWidth: 1, trailEdgeWidth: 1, dryness: 0.5, patchGain: 0, aspectGain: 0, reliefGain: 0 };

  /** Apply the biome's species remap (cached per source mix). */
  private remap(base: Record<string, number>): Record<string, number> {
    const rm = this.biome.speciesRemap;
    if (!rm) return base;
    let out = this.remapCache.get(base);
    if (out) return out;
    out = {};
    for (const [k, w] of Object.entries(base)) {
      const to = rm[k] ?? { [k]: 1 };
      for (const [k2, f] of Object.entries(to)) out[k2] = (out[k2] ?? 0) + w * f;
    }
    this.remapCache.set(base, out);
    return out;
  }

  /** Mix the forest canopy colour into far terrain so distant forests read as masses. */
  paintCanopy(x: number, z: number, out: RGB, amount: number): RGB {
    const d = this.forestDensity(x, z);
    if (d <= 0) return out;
    const n = this.colorNoise.noise(x / 40, z / 40) * 0.5 + 0.5;
    const canopy: RGB = [0, 0, 0];
    lerpInto(this.pal.pineDark, this.pal.pineMid, 0.3 + n * 0.5, canopy);
    mixInto(out, canopy, smoothstep(0.05, 0.5, d) * amount);
    return out;
  }

  /**
   * Forest density averaged over a ring of `habitat.forestBlur` metres: the forest floor fades in over
   * that distance instead of switching colour at a zone's edge (zone density steps there).
   */
  forestCover(x: number, z: number): number {
    // Smooth by construction, so it is sampled on a grid (cached) and interpolated.
    const g = config.habitat.forestBlurGrid;
    const fx = x / g, fz = z / g;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const a = this.coverAt(ix, iz), b = this.coverAt(ix + 1, iz), c = this.coverAt(ix, iz + 1), d = this.coverAt(ix + 1, iz + 1);
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  private coverCache = new Map<number, number>();
  private coverAt(ix: number, iz: number): number {
    const key = (ix + 32768) * 65536 + (iz + 32768);
    let v = this.coverCache.get(key);
    if (v !== undefined) return v;
    const g = config.habitat.forestBlurGrid;
    const r = config.habitat.forestBlur;
    const x = ix * g, z = iz * g;
    let sum = this.forestDensity(x, z);
    for (let i = 0; i < FOREST_TAPS; i++) sum += this.forestDensity(x + RING[i][0] * r, z + RING[i][1] * r);
    v = sum / (FOREST_TAPS + 1);
    this.coverCache.set(key, v);
    return v;
  }

  /** What grows here (habitat.ts). `h` is the ground height at (x, z). */
  habitat(x: number, z: number, h: number, out: Habitat): Habitat {
    const c = config.habitat;
    const s = this.sampler;
    const r = c.reliefRadius;
    const mean = (s.height(x - r, z) + s.height(x + r, z) + s.height(x, z - r) + s.height(x, z + r)) / 4;
    s.normal(x, z, 1.5, _n);
    const [ax, az] = c.dryAspect;
    const al = Math.hypot(ax, az) || 1;
    const hit = s.nearestPath(x, z);
    this.habitatIn.forest = this.forestCover(x, z);
    // The shore as it is now: at the water, down the dried bed from the old one.
    this.habitatIn.shore = s.shoreDistance(x, z);
    this.habitatIn.trailEdge = hit ? hit.distance - hit.halfWidth : Infinity;
    this.habitatIn.relief = h - mean;
    this.habitatIn.aspect = clamp(((_n[0] * ax + _n[2] * az) / al) * c.aspectSteepness, -1, 1);
    this.habitatIn.patch = this.colorNoise.fbm(x / 90, z / 90, 3) * 0.5 + 0.5;
    const hr = this.habitatRules;
    hr.forestFrom = c.forestFrom;
    hr.forestTo = c.forestTo;
    hr.shoreWidth = c.shoreWidth;
    hr.trailEdgeWidth = c.trailEdgeWidth;
    hr.dryness = this.biome.dryness;
    hr.patchGain = c.patchGain;
    hr.aspectGain = c.aspectGain;
    hr.reliefGain = c.reliefGain;
    return habitatAt(this.habitatIn, hr, out);
  }

  /**
   * Ground colour (linear RGB) from habitat (dryness, forest floor, trampled
   * trail edges, wet shore), slope, trail and water. `ny` is the normal's up
   * component.
   */
  groundColor(x: number, z: number, h: number, ny: number, out: RGB): RGB {
    const p = this.pal;
    const c = config.habitat;
    const cn = this.colorNoise;
    const hab = this.habitat(x, z, h, _hab);
    const mottle = cn.noise(x / 9, z / 9) * 0.5 + 0.5;

    // Grass: green in hollows, shade and by water; gold on sunny knolls.
    lerpInto(p.grassGreen, p.grassDry, hab.dryness, out);
    mixInto(out, p.grassWarm, smoothstep(0.35, 0.95, mottle) * 0.5);
    // Value variation: painterly darker swathes.
    const shade = 0.82 + 0.3 * (cn.fbm(x / 35 + 5, z / 35 - 3, 2) * 0.5 + 0.5);
    out[0] *= shade;
    out[1] *= shade;
    out[2] *= shade;

    // Forest floor, with dabs of leaf and needle litter.
    if (hab.forestFloor > 0) {
      const floor: RGB = [0, 0, 0];
      lerpInto(p.forestFloor, p.forestFloorDark, mottle, floor);
      const dab = smoothstep(0.15, 0.55, cn.noise(x / c.litterScale + 31, z / c.litterScale - 17));
      mixInto(floor, p.litter, dab * c.litterAmount);
      mixInto(out, floor, hab.forestFloor * 0.85);
    }

    // Trampled, dusty grass beside trails.
    if (hab.trailEdge > 0) mixInto(out, p.trampled, hab.trailEdge * c.trampled * (0.7 + 0.3 * mottle));

    // Shore: damp green band, then wet mud at the waterline (no green out on the dried bed).
    const bed = this.sampler.lakebed(x, z);
    if (hab.shore > 0) {
      const wet = smoothstep(0.55, 0.95, hab.shore);
      mixInto(out, p.shoreGreen, hab.shore * (1 - wet) * c.shoreGreen * (1 - bed));
      mixInto(out, p.mudWet, wet * c.shoreWet);
    }

    // The lake has dropped: the dried bed's cracked mud, pale and dusty high up, darker toward the water;
    // faint rings where it stood in earlier summers; and the bleached ring just under the old line.
    const hw = this.sampler.highWater;
    if (hw !== null && this.sampler.lake) {
      const lb = c.lakebed;
      const below = hw - h;
      const span = Math.max(0.1, hw - (this.sampler.waterLevel ?? hw));
      const near = 1 - smoothstep(1, 4, this.sampler.lake.distance(x, z));
      if (bed > 0) {
        const mud: RGB = [0, 0, 0];
        lerpInto(p.mudDry, p.mudWet, smoothstep(span - lb.damp - 0.4, span - 0.05, below), mud);
        const crack = 1 - lb.mottle + lb.mottle * 2 * (cn.noise(x / 3.5 + 11, z / 3.5 - 7) * 0.5 + 0.5);
        mud[0] *= crack;
        mud[1] *= crack;
        mud[2] *= crack;
        const wob = cn.noise(x / 14, z / 14) * 0.18;
        const ring = smoothstep(0.82, 1, Math.cos(((below + wob) / lb.ringSpacing) * Math.PI * 2)) * lb.ringFaint * (1 - smoothstep(span * 0.5, span * 0.9, below));
        mixInto(mud, p.lakeRing, ring);
        mixInto(out, mud, bed);
      }
      const ringT = near * smoothstep(-lb.ringAbove, 0.05, below) * (1 - smoothstep(lb.ringDepth * 0.6, lb.ringDepth, below));
      if (ringT > 0) mixInto(out, p.lakeRing, ringT * lb.ring * (0.85 + 0.15 * mottle));
    }

    // Rock on steep ground; higher slopes go cooler. A path's own cut and
    // fill banks stay mostly grassed, so they do not read as a second path.
    const hit = this.sampler.nearestPath(x, z);
    const bank = hit ? 1 - smoothstep(hit.halfWidth + hit.blend * 0.7, hit.halfWidth + hit.blend, hit.distance) : 0;
    const slope = 1 - ny;
    const rockT = smoothstep(c.rockSlope[0], c.rockSlope[1], slope + (mottle - 0.5) * 0.08) * lerp(1, c.bankRock, bank);
    if (rockT > 0) {
      const rock: RGB = [0, 0, 0];
      lerpInto(p.rockLit, p.rockShade, smoothstep(0.35, 0.7, slope), rock);
      mixInto(out, rock, rockT);
    }

    // Paths: dirt trails and gravel streets. Paved roads are meshes (Roads.ts): under them the ground is
    // road grey well inside the asphalt edge only, so none shows past it. Unpaved roads with a look are
    // meshes too, with their own ragged edge: the ground stays as it is round them.
    if (hit && hit.surface === 'paved') {
      const edge = hit.halfWidth - c.underRoadInset;
      if (edge > 0) mixInto(out, p.underRoad, 1 - smoothstep(edge - 0.5, edge, hit.distance));
    }
    const cover = this.sampler.pathCover(hit);
    if (hit && cover > 0 && hit.surface !== 'paved' && !hit.drawn) {
      const t: RGB = [0, 0, 0];
      if (hit.surface === 'gravel') lerpInto(p.gravel, p.dirt, mottle * c.gravelDirt, t);
      else lerpInto(p.trail, p.dirt, mottle * 0.7, t);
      mixInto(out, t, cover);
    }

    // Under water: wet mud fading to the lake bed.
    const wl = this.sampler.waterLevel;
    if (wl !== null) {
      const depth = wl - h;
      if (depth > -0.3) mixInto(out, p.mudWet, smoothstep(-0.3, 0.1, depth) * c.shoreWet);
      if (depth > 0) mixInto(out, p.lakeBed, smoothstep(0, 1.5, depth));
    }
    return out;
  }
}

const _n: [number, number, number] = [0, 1, 0];
const FOREST_TAPS = 8;
const RING: [number, number][] = Array.from({ length: FOREST_TAPS }, (_, i) => [Math.cos((i / FOREST_TAPS) * Math.PI * 2), Math.sin((i / FOREST_TAPS) * Math.PI * 2)]);
const _hab: Habitat = { forestFloor: 0, meadow: 0, shore: 0, trailEdge: 0, dryness: 0 };

function lerpInto(a: RGB, b: RGB, t: number, out: RGB): RGB {
  out[0] = lerp(a[0], b[0], t);
  out[1] = lerp(a[1], b[1], t);
  out[2] = lerp(a[2], b[2], t);
  return out;
}

function mixInto(out: RGB, c: RGB, t: number): void {
  out[0] = lerp(out[0], c[0], t);
  out[1] = lerp(out[1], c[1], t);
  out[2] = lerp(out[2], c[2], t);
}
