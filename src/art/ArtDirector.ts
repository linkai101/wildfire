/**
 * Owns the named art presets and the live preset. `apply(name, seconds)`
 * blends from the current look to a named preset (the sequencer will call
 * this later); `sync()` pushes the live preset to uniforms, sun and post.
 */
import presetFile from '../data/art-presets.json';
import { config } from '../config';
import { artUniforms } from './uniforms';
import { assignDeep, cloneDeep, easeInOut, lerpPreset, sunDirection, type ArtPreset, type PresetMap } from './presetMath';
import type { Sun } from './Lighting';
import type { Post } from './Post';

interface Blend {
  from: ArtPreset;
  to: ArtPreset;
  t: number;
  duration: number;
}

export class ArtDirector {
  readonly presets: PresetMap;
  /** The preset currently on screen; the tuning panel edits this in place. */
  readonly live: ArtPreset;
  currentName: string;
  private blend: Blend | null = null;
  private listeners = new Set<(name: string) => void>();

  constructor(
    private sun: Sun,
    private post: Post,
    initial?: string,
  ) {
    this.presets = cloneDeep(presetFile.presets as unknown as PresetMap);
    const name = initial && this.presets[initial] ? initial : presetFile.default;
    this.currentName = name;
    this.live = cloneDeep(this.presets[name]);
    this.sync();
  }

  get names(): string[] {
    return Object.keys(this.presets);
  }

  get blending(): boolean {
    return this.blend !== null;
  }

  onPresetChanged(fn: (name: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Blend to a named preset over `seconds` (0 = snap). */
  apply(name: string, seconds = 0): void {
    const target = this.presets[name];
    if (!target) throw new Error(`Unknown art preset "${name}"`);
    this.currentName = name;
    if (seconds <= 0) {
      this.blend = null;
      assignDeep(this.live as unknown as Record<string, unknown>, cloneDeep(target) as unknown as Record<string, unknown>);
      this.sync();
    } else {
      this.blend = { from: cloneDeep(this.live), to: cloneDeep(target), t: 0, duration: seconds };
    }
    this.listeners.forEach((fn) => fn(name));
  }

  /** Store the live values back into the named preset (tuning panel). */
  saveLiveAs(name: string): void {
    this.presets[name] = cloneDeep(this.live);
  }

  update(dt: number): void {
    if (!this.blend) return;
    const b = this.blend;
    b.t = Math.min(1, b.t + dt / b.duration);
    const mixed = lerpPreset(b.from, b.to, easeInOut(b.t));
    assignDeep(this.live as unknown as Record<string, unknown>, mixed as unknown as Record<string, unknown>);
    if (b.t >= 1) this.blend = null;
    this.sync();
  }

  /** Push the live preset (and wind/flatten config) to every consumer. */
  sync(): void {
    const p = this.live;
    const u = artUniforms;
    const d = sunDirection(p.sun.azimuth, p.sun.elevation);
    u.uSunDir.value.set(d[0], d[1], d[2]);
    this.sun.direction.set(d[0], d[1], d[2]);
    this.sun.light.color.set(p.sun.color);
    this.sun.light.intensity = p.sun.intensity * Math.min(1, Math.max(0, (p.sun.elevation + 2) / 4));
    u.uSunColor.value.set(p.sun.color);
    u.uSunLight.value = this.sun.light.intensity;
    u.uSunDisc.value.set(p.sun.discSize, p.sun.discStrength);

    u.uSkyHorizon.value.set(p.sky.horizon);
    u.uSkyLow.value.set(p.sky.low);
    u.uSkyMid.value.set(p.sky.mid);
    u.uSkyTop.value.set(p.sky.top);
    u.uSkyStops.value.fromArray(p.sky.stops);
    u.uSkyAway.value.set(p.sky.away);
    u.uSkyAwayAmt.value = p.sky.awayAmount;
    u.uSunGlowColor.value.set(p.sky.glowColor);
    u.uSunGlow.value.set(p.sky.glowPower, p.sky.glowStrength, p.sky.glowWide);
    u.uCloudLit.value.set(p.sky.cloudLit);
    u.uCloudShade.value.set(p.sky.cloudShade);
    u.uCloud.value.set(p.sky.cloudCover, p.sky.cloudOpacity, p.sky.cloudScale);
    u.uStars.value = p.sky.stars;

    u.uHemiSky.value.set(p.light.hemiSky);
    u.uHemiGround.value.set(p.light.hemiGround);
    u.uAmbient.value = p.light.ambient;
    u.uShadowTint.value.set(p.light.shadowTint);
    u.uShadowTintAmt.value = p.light.shadowTintAmount;
    this.sun.light.shadow.intensity = p.light.shadowStrength;
    u.uWrap.value = p.light.wrap;
    u.uRim.value.set(p.light.rimStrength, p.light.rimPower);

    u.uFogDensity.value = p.fog.density;
    u.uFogHeight.value.set(p.fog.heightDensity, p.fog.heightFalloff, p.fog.heightBase);
    u.uHaze.value.set(p.fog.hazeDesaturate, p.fog.hazeLighten, p.fog.hazeRate);
    u.uFogMax.value = p.fog.max;
    u.uFogGlow.value = p.fog.glow;

    u.uRidgeColor.value.set(p.ridges.color);
    u.uRidgeHaze.value.set(p.ridges.hazeNear, p.ridges.hazeFar);
    u.uRidgeMist.value = p.ridges.mist;

    const w = config.wind;
    u.uWind.value.set(w.strength, w.speed, w.gust);
    const v = config.vegetation;
    u.uFlatten.value.set(v.flattenStart, v.flattenEnd, v.flattenAmount);
    const r = config.render;
    u.uHorizonFade.value.set(r.horizonFadeStart, r.horizonFadeEnd);

    this.post.apply(p.post);
  }
}
