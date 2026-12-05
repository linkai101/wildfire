/**
 * World fields shared by terrain painting and vegetation scatter: forest
 * density from level zones + organic clearings, species mix, and ground
 * colour. Pure: no Three.js.
 */
import type { Config } from '../config';
import type { BiomeDef } from '../art/palette';
import { hexToLinear, type RGB } from '../art/color';
import type { HeightSampler } from './HeightSampler';
import type { LevelZone, Vec2 } from './levelTypes';
import { Noise2D, clamp, lerp, smoothstep } from './noise';
import { config } from '../config';
import { habitatAt, type Habitat, type HabitatInputs, type HabitatRules } from './habitat';

export function pointInPolygon(x: number, z: number, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export type LinearPalette = { [K in keyof BiomeDef['palette']]: RGB };

export class WorldFields {
  readonly pal: LinearPalette;
  private clearNoise: Noise2D;
  private colorNoise: Noise2D;
  private half: number;

  constructor(
    readonly sampler: HeightSampler,
    readonly zones: LevelZone[],
    readonly biome: BiomeDef,
    readonly veg: Config['vegetation'],
    playableSize: number,
    seed: number,
  ) {
    this.pal = Object.fromEntries(
      Object.entries(biome.palette).map(([k, v]) => [k, hexToLinear(v)]),
    ) as LinearPalette;
    this.clearNoise = new Noise2D(seed + 7);
    this.colorNoise = new Noise2D(seed + 13);
    this.half = playableSize / 2;
  }

  isPlayable(x: number, z: number): boolean {
    return Math.abs(x) <= this.half && Math.abs(z) <= this.half;
  }

  /** The zone that owns this point (last listed wins), if any. */
  zoneAt(x: number, z: number): LevelZone | null {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      if (pointInPolygon(x, z, this.zones[i].polygon)) return this.zones[i];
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
    if (this.isPlayable(x, z)) {
      const zone = this.zoneAt(x, z);
      base = zone ? zone.density : 0;
      open = zone?.clearings ?? 1;
    } else {
      base = this.veg.outerDensity;
    }
    return clamp(base * this.biome.density * lerp(1, this.clearing(x, z), open), 0, 1);
  }

  speciesAt(x: number, z: number): Record<string, number> {
    if (!this.isPlayable(x, z)) return this.biome.outerSpecies;
    const base = this.zoneAt(x, z)?.species ?? this.biome.defaultSpecies;
    return this.remap(base);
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
    this.habitatIn.forest = this.forestDensity(x, z);
    this.habitatIn.shore = s.lake ? s.lake.distance(x, z) : Infinity;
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

    // Shore: damp green band, then wet mud at the waterline.
    if (hab.shore > 0) {
      const wet = smoothstep(0.55, 0.95, hab.shore);
      mixInto(out, p.shoreGreen, hab.shore * (1 - wet) * c.shoreGreen);
      mixInto(out, p.mudWet, wet * c.shoreWet);
    }

    // Rock on steep ground; higher slopes go cooler.
    const slope = 1 - ny;
    const rockT = smoothstep(0.22, 0.42, slope + (mottle - 0.5) * 0.08);
    if (rockT > 0) {
      const rock: RGB = [0, 0, 0];
      lerpInto(p.rockLit, p.rockShade, smoothstep(0.35, 0.7, slope), rock);
      mixInto(out, rock, rockT);
    }

    // Paths: dirt trails, gravel streets, the paved road.
    const hit = this.sampler.nearestPath(x, z);
    const cover = this.sampler.pathCover(hit);
    if (hit && cover > 0) {
      const t: RGB = [0, 0, 0];
      if (hit.surface === 'paved') lerpInto(p.asphalt, p.asphaltWorn, smoothstep(0.3, 1, mottle) * c.asphaltWear, t);
      else if (hit.surface === 'gravel') lerpInto(p.gravel, p.dirt, mottle * c.gravelDirt, t);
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
