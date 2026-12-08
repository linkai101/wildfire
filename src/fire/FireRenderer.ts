/**
 * Draws a FireDirector's fires:
 *  - burn maps: the fine and coarse fire grids as textures (char, heat,
 *    steam) that every stylised material reads for scars, embers and fire
 *    light (src/art/StylisedMaterial.ts), uploaded only when they change
 *  - flames, smoke and embers (one draw each), from sites picked around the
 *    camera a few times a second: dense near, sparse and larger far, nothing
 *    past their range
 *  - smoke haze over sky and fog: the scene's, plus more near big fires
 *
 * Only the loaded map's square has detail (flames on every hot cell, wisps,
 * embers, steam). Fires elsewhere show as columns, coarse scars and big far
 * flames.
 */
import { DataTexture, Group, LinearFilter, RGBAFormat, UnsignedByteType, Vector3, type Scene } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { hash2 } from '../world/noise';
import { playableRect, type Rect } from '../world/levelTypes';
import { Terrain } from '../world/Terrain';
import type { World } from '../world/World';
import type { FireDirector } from './FireDirector';
import type { AreaStats, FireField } from './FireField';
import { shapeRadius } from './fireShape';
import { windVector, type FireArea } from './fireTypes';
import { Embers } from './Embers';
import { Flames, type FlameSite } from './Flames';
import { Smoke, type SmokeEmitter } from './Smoke';

/** Default smoke scale for an area (fireTypes FireArea.smoke). */
export function smokeScaleOf(a: FireArea, defaultIntensity: number): number {
  if (a.smoke !== undefined) return a.smoke;
  const i = a.intensity ?? defaultIntensity;
  if (a.state === 'burning') return 0.35 + 0.65 * i;
  if (a.state === 'smouldering') return 0.3 * i;
  return 0;
}

export class FireRenderer {
  readonly group = new Group();
  readonly flames = new Flames();
  readonly smoke = new Smoke();
  readonly embers = new Embers();
  /** Current haze (0..1), for the debug overlay. */
  haze = 0;
  private hazeTarget = 0;
  private nearTex: DataTexture;
  private farTex: DataTexture;
  private glowTex: DataTexture;
  private glowW: number;
  private glowH: number;
  private glowTmp: Float32Array;
  private glowTmp2: Float32Array;
  private farGlow: Float32Array;
  private farTmp: Float32Array;
  private uploaded = { near: -1, far: -1, at: -Infinity };
  private refreshed = { at: -Infinity, version: -1, near: -1, far: -1, x: Infinity, z: Infinity };
  private playable: Rect;
  private time = 0;

  constructor(
    private scene: Scene,
    private fire: FireDirector,
    private world: World,
  ) {
    this.group.name = 'fire';
    this.group.add(this.flames.mesh, this.smoke.mesh, this.embers.points);
    scene.add(this.group);
    this.playable = playableRect(world.level);
    const n = fire.near;
    const f = fire.far;
    this.nearTex = dataTexture(n.nx, n.nz);
    this.farTex = dataTexture(f.nx, f.nz);
    this.glowW = Math.ceil(n.nx / 4);
    this.glowH = Math.ceil(n.nz / 4);
    this.glowTex = dataTexture(this.glowW, this.glowH);
    this.glowTmp = new Float32Array(this.glowW * this.glowH);
    this.glowTmp2 = new Float32Array(this.glowW * this.glowH);
    this.farGlow = new Float32Array(f.nx * f.nz);
    this.farTmp = new Float32Array(f.nx * f.nz);
    const u = artUniforms;
    u.uBurnMap.value = this.nearTex;
    u.uBurnFar.value = this.farTex;
    u.uFireGlow.value = this.glowTex;
    u.uBurnRect.value.set(n.x0, n.z0, 1 / (n.nx * n.cell), 1 / (n.nz * n.cell));
    u.uBurnFarRect.value.set(f.x0, f.z0, 1 / (f.nx * f.cell), 1 / (f.nz * f.cell));
    this.syncConfig();
  }

  set pixelRatio(v: number) {
    this.embers.pixelRatio = v;
  }

  /** Once a frame. `time` drives shader clocks (frozen in shot mode). */
  update(dt: number, cam: Vector3): void {
    this.time += dt;
    const fire = this.fire;
    const c = config.fire;
    const on = fire.areaList.length > 0 || fire.near.busy || fire.far.busy;
    artUniforms.uFireOn.value = on ? 1 : 0;

    // Burn maps, throttled while they keep changing.
    const changed = fire.near.version !== this.uploaded.near || fire.far.version !== this.uploaded.far;
    if (changed && this.time - this.uploaded.at >= 1 / c.uploadHz) this.upload();

    // Sites (none to pick while there is no fire and nothing is drawn).
    const r = this.refreshed;
    const idle = !on && fire.columns.length === 0 && this.flames.count + this.smoke.count + this.embers.count === 0;
    const moved = Math.hypot(cam.x - r.x, cam.z - r.z) > c.refreshDistance;
    const fieldChanged = fire.version !== r.version || fire.near.version !== r.near || fire.far.version !== r.far;
    if (!idle && (moved || (fieldChanged && this.time - r.at >= c.refreshSeconds) || this.time - r.at >= c.refreshSeconds * 6)) this.refresh(cam);
    else if (idle && fieldChanged) this.refresh(cam);

    // Wind, haze and the flicker of fire light.
    const [wx, wz] = windVector(fire.wind);
    for (const s of [this.flames, this.smoke, this.embers]) {
      s.windDir.set(wx, wz);
      s.windSpeed.value = fire.wind.speed;
    }
    const h = c.haze;
    const target = Math.min(1, fire.haze + this.hazeTarget);
    this.haze += (target - this.haze) * (1 - Math.exp(-dt / Math.max(h.settle, 1e-3)));
    artUniforms.uSmokeHaze.value.w = this.haze;
    const t = artUniforms.uTime.value;
    artUniforms.uFireLight.value = c.look.light * (0.9 + 0.06 * Math.sin(t * 8.3) + 0.04 * Math.sin(t * 13.7));
  }

  /** Write the fire grids into their textures. */
  private upload(): void {
    const n = this.fire.near;
    const f = this.fire.far;
    const steamMax = Math.max(config.fire.steamSeconds, 1e-3);
    writeTexture(this.nearTex, n, steamMax, null);
    // Fire light: heat pooled 4×4, blurred to the light's reach.
    const gw = this.glowW, gh = this.glowH;
    const pooled = this.glowTmp;
    pooled.fill(0);
    for (let j = 0; j < n.nz; j++)
      for (let i = 0; i < n.nx; i++) {
        const h = n.heat[j * n.nx + i];
        if (h > 0) pooled[(j >> 2) * gw + (i >> 2)] += h / 16;
      }
    const radius = Math.max(1, Math.round(config.fire.look.lightReach / (n.cell * 4)));
    boxBlur(pooled, this.glowTmp2, gw, gh, radius);
    boxBlur(pooled, this.glowTmp2, gw, gh, radius);
    const gain = config.fire.look.lightGain;
    const g = this.glowTex.image.data as Uint8Array;
    for (let k = 0; k < gw * gh; k++) g[k * 4] = Math.round(255 * (1 - Math.exp(-pooled[k] * gain)));
    this.glowTex.needsUpdate = true;
    // The coarse grid carries its own light in alpha.
    if (f.version !== this.uploaded.far) {
      const fl = this.farGlow;
      fl.set(f.heat);
      boxBlur(fl, this.farTmp, f.nx, f.nz, 1);
      for (let k = 0; k < fl.length; k++) fl[k] = 1 - Math.exp(-fl[k] * gain * 0.5);
      writeTexture(this.farTex, f, steamMax, fl);
    }
    this.uploaded = { near: n.version, far: f.version, at: this.time };
  }

  /** Pick flame, ember and smoke sites around the camera. */
  private refresh(cam: Vector3): void {
    const fire = this.fire;
    this.refreshed = { at: this.time, version: fire.version, near: fire.near.version, far: fire.far.version, x: cam.x, z: cam.z };
    const flames = this.flameSites(cam);
    this.flames.set(flames);
    this.embers.set(this.emberOrigins(flames, cam));
    this.smoke.set(this.smokeEmitters(cam));
  }

  private flameSites(cam: Vector3): FlameSite[] {
    const c = config.fire.flames;
    const out: (FlameSite & { d: number })[] = [];
    const sampler = this.world.sampler;
    const fields = this.world.fields;
    const near = this.fire.near;
    const outHeat = config.fire.outHeat;
    const site = (x: number, z: number, heat: number, k: number, scale: number, coarse: boolean, d: number) => {
      const h1 = hash2(k, 11, 3) / 4294967296;
      const h2 = hash2(k, 12, 5) / 4294967296;
      const h3 = hash2(k, 13, 7) / 4294967296;
      const cell = coarse ? this.fire.far.cell : near.cell;
      const px = x + (h1 - 0.5) * cell * 0.9;
      const pz = z + (h2 - 0.5) * cell * 0.9;
      const ground = coarse ? Terrain.coarseHeight(sampler, this.playable, px, pz) : sampler.height(px, pz);
      const crown = heat > c.crownHeat && h2 < c.crownShare && fields.forestDensity(px, pz) > c.crownForest;
      let height = crown ? c.crownHeight * (0.6 + 0.6 * h3) * heat : (c.heightLow + (c.heightHigh - c.heightLow) * heat) * (0.7 + 0.6 * h3);
      height *= scale;
      const y = ground + (crown ? height * 0.15 * h1 : 0);
      out.push({ x: px, y, z: pz, width: height * c.width * (crown ? 1.25 : 1), height, heat, seed: h3, d });
    };
    // Fine grid: every hot cell near, every 2nd/4th one further out (larger).
    const nx = near.nx;
    for (let k = 0; k < near.heat.length; k++) {
      const heat = near.heat[k];
      if (heat <= outHeat) continue;
      const x = near.cellX(k), z = near.cellZ(k);
      const d = Math.hypot(x - cam.x, z - cam.z);
      if (d > c.far) continue;
      const s = d < c.near ? 1 : d < c.near * 2.5 ? 2 : 4;
      if (s > 1 && ((k % nx) % s !== 0 || Math.floor(k / nx) % s !== 0)) continue;
      const chance = Math.max(c.density * heat * s, d < c.near && heat > 0.15 ? c.minNear : 0);
      if (hash2(k, 1, 9) / 4294967296 > chance) continue;
      const fs = near.flameScaleOf(k);
      site(x, z, heat, k, (s === 1 ? 1 : 1 + (s - 1) * 0.45) * fs, false, d);
      // Close up, hot cells carry a second, smaller tongue.
      if (d < c.near * 0.5 && heat > 0.3 && hash2(k, 4, 9) / 4294967296 < heat) site(x, z, heat * 0.7, k + 5e6, 0.75 * fs, false, d);
    }
    // Coarse grid, outside the fine one: big flames far away.
    const far = this.fire.far;
    for (let k = 0; k < far.heat.length; k++) {
      const heat = far.heat[k];
      if (heat <= outHeat) continue;
      const x = far.cellX(k), z = far.cellZ(k);
      if (near.index(x, z) >= 0) continue;
      const d = Math.hypot(x - cam.x, z - cam.z);
      if (d > c.far) continue;
      if (hash2(k, 2, 9) / 4294967296 > Math.min(1, c.density * heat * 3)) continue;
      site(x, z, heat, k + 1e7, c.farScale * far.flameScaleOf(k), true, d);
    }
    if (out.length > c.max) {
      out.sort((a, b) => a.d - b.d);
      out.length = c.max;
    }
    // Far to near, so additive cards blend the same way each refresh.
    out.sort((a, b) => b.d - a.d);
    return out;
  }

  private emberOrigins(flames: (FlameSite & { d?: number })[], cam: Vector3): { x: number; y: number; z: number; seed: number; heat: number }[] {
    const e = config.fire.embers;
    const out: { x: number; y: number; z: number; seed: number; heat: number }[] = [];
    for (const f of flames) {
      if (Math.hypot(f.x - cam.x, f.z - cam.z) > e.range) continue;
      const n = Math.max(1, Math.round(f.heat * 3));
      for (let i = 0; i < n && out.length < e.max; i++) out.push({ x: f.x, y: f.y + f.height * 0.5, z: f.z, seed: f.seed * 97 + i * 13.37, heat: f.heat });
    }
    return out;
  }

  private smokeEmitters(cam: Vector3): SmokeEmitter[] {
    const c = config.fire;
    const s = c.smoke;
    const fire = this.fire;
    const sampler = this.world.sampler;
    const ground = (x: number, z: number) => (fire.near.index(x, z) >= 0 ? sampler.height(x, z) : Terrain.coarseHeight(sampler, this.playable, x, z));
    const nearStats = byId(fire.near.areaStats());
    const farStats = byId(fire.far.areaStats());
    const columns: SmokeEmitter[] = [];
    let hazeHeat = 0;
    for (const a of fire.areaList) {
      const wholly = fire.isWhollyNear(a);
      const field: FireField = wholly ? fire.near : fire.far;
      const st = (wholly ? nearStats : farStats).get(a.id);
      if (!st) continue;
      // Haze from fire near the camera.
      const d = Math.hypot(st.x - cam.x, st.z - cam.z) - shapeRadius(a.shape);
      hazeHeat += st.heat * st.maxHeat * (1 - smoothstep01(d / c.haze.reach));
      const scale = smokeScaleOf(a, c.defaultIntensity);
      if (scale <= 0) continue;
      const size = Math.sqrt(st.heat);
      const k = Math.min(3, Math.max(0.25, size / 60));
      const nCols = Math.max(1, Math.min(6, Math.round(size / 140)));
      const pts = nCols > 1 ? field.hotSamples(a.id, nCols) : [{ x: st.x, z: st.z, heat: st.maxHeat }];
      const smoulder = a.state === 'smouldering';
      pts.forEach((p, i) => {
        const height = s.columnHeight * scale * Math.min(1.4, 0.35 + 0.65 * k) * (smoulder ? 0.5 : 1);
        const grow = Math.sqrt(scale * k);
        columns.push({
          x: p.x,
          y: ground(p.x, p.z),
          z: p.z,
          height,
          radius: s.columnRadius * grow,
          life: s.life * Math.max(0.25, Math.sqrt(height / s.columnHeight)),
          sizeBase: s.sizeBase * Math.max(0.3, grow),
          sizeTop: s.sizeTop * Math.max(0.2, grow),
          density: Math.min(1, 0.45 + 0.4 * scale) * (smoulder ? 0.7 : 1),
          glow: a.state === 'burning' ? (a.intensity ?? c.defaultIntensity) : 0.12,
          steam: 0,
          count: puffCount(s.puffs * Math.min(1.5, scale * k) / Math.sqrt(nCols), height, s.sizeBase * Math.max(0.3, grow), s.sizeTop * Math.max(0.2, grow)),
          seed: (hash2(i, a.id.length, strHash(a.id)) / 4294967296) * 1000,
        });
      });
    }
    for (const col of fire.columns) {
      const [x, z] = col.position;
      const i = col.intensity ?? 0.8;
      const height = col.height ?? s.columnHeight;
      const radius = col.radius ?? s.columnRadius;
      // Puffs grow with a wider column (so it stays solid) and with a taller one.
      const wide = Math.sqrt(radius / s.columnRadius);
      const sizeBase = s.sizeBase * wide;
      const sizeTop = s.sizeTop * wide * Math.sqrt(height / s.columnHeight);
      columns.push({
        x,
        y: ground(x, z),
        z,
        height,
        radius,
        life: s.life * Math.max(0.25, Math.sqrt(height / s.columnHeight)),
        sizeBase,
        sizeTop,
        density: i,
        glow: col.glow ?? 0.5,
        steam: 0,
        count: puffCount(s.puffs * i, height, sizeBase, sizeTop),
        seed: (strHash(col.id) % 1000) + 0.5,
      });
    }
    this.hazeTarget = c.haze.autoMax * Math.min(1, hazeHeat / c.haze.fullArea);

    // Wisps and steam over the fine grid, near the camera.
    const near = fire.near;
    const range = s.wispRange;
    const i0 = Math.max(0, Math.floor((cam.x - range - near.x0) / near.cell));
    const i1 = Math.min(near.nx - 1, Math.floor((cam.x + range - near.x0) / near.cell));
    const j0 = Math.max(0, Math.floor((cam.z - range - near.z0) / near.cell));
    const j1 = Math.min(near.nz - 1, Math.floor((cam.z + range - near.z0) / near.cell));
    let hot = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (near.heat[j * near.nx + i] > c.outHeat) hot++;
    const p = hot ? Math.min(1, s.wisps / hot) : 0;
    const wisps: SmokeEmitter[] = [];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * near.nx + i;
        const heat = near.heat[k];
        const steam = near.steam[k];
        if (heat <= c.outHeat && steam <= 0) continue;
        const x = near.cellX(k), z = near.cellZ(k);
        if (Math.hypot(x - cam.x, z - cam.z) > range) continue;
        if (steam > 0) {
          const st = Math.min(1, steam / Math.max(c.steamSeconds, 1e-3));
          wisps.push({ x, y: sampler.height(x, z), z, height: s.steamHeight, radius: near.cell * 0.6, life: 4, sizeBase: s.steamSize * 0.3, sizeTop: s.steamSize, density: Math.min(1, 1.6 * st), glow: 0, steam: 1, count: 4, seed: k * 0.37 });
          continue;
        }
        if (hash2(i, j, 21) / 4294967296 > p) continue;
        wisps.push({
          x,
          y: sampler.height(x, z),
          z,
          height: s.wispHeight * (0.5 + heat),
          radius: near.cell,
          life: 12,
          sizeBase: s.wispSize * 0.4,
          sizeTop: s.wispSize * 2,
          density: 0.3 + 0.35 * heat,
          glow: heat * 0.8,
          steam: 0,
          count: 1,
          seed: k * 0.73,
        });
      }
    // Far columns first, near wisps last (drawn in this order).
    columns.sort((a, b) => Math.hypot(b.x - cam.x, b.z - cam.z) - Math.hypot(a.x - cam.x, a.z - cam.z));
    return [...columns, ...wisps];
  }

  /** Re-read config.fire (debug panel). */
  syncConfig(): void {
    const l = config.fire.look;
    const u = artUniforms;
    u.uCharColor.value.set(l.charColor);
    u.uAshColor.value.set(l.ashColor);
    u.uScorchColor.value.set(l.scorchColor);
    u.uLeafScorchColor.value.set(l.leafScorchColor);
    u.uBurnLook.value.set(l.charAmount, l.scorchAmount, l.ash, l.ashScale);
    u.uLeafBurn.value.set(l.leafKeep, l.leafDropStart, l.leafDropEnd, l.plantBurnAway);
    u.uEmberColor.value.set(l.emberColor);
    u.uEmber.value.set(l.ember, l.emberFlicker);
    u.uFireLightColor.value.set(l.lightColor);
    const h = config.fire.haze;
    const hc = u.uSmokeHaze.value;
    const col = u.uFireLightColor.value.clone().set(h.color);
    hc.set(col.r, col.g, col.b, hc.w);
    u.uSmokeFx.value.set(h.fogBoost, h.sunDim);
    this.flames.syncConfig();
    this.smoke.syncConfig();
    this.embers.syncConfig();
    // Re-pick sites and re-upload with the new values.
    this.refreshed.at = -Infinity;
    this.refreshed.version = -1;
    this.uploaded.near = -1;
    this.uploaded.far = -1;
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.flames.dispose();
    this.smoke.dispose();
    this.embers.dispose();
    this.nearTex.dispose();
    this.farTex.dispose();
    this.glowTex.dispose();
    artUniforms.uFireOn.value = 0;
    artUniforms.uSmokeHaze.value.w = 0;
  }
}

function dataTexture(w: number, h: number): DataTexture {
  const t = new DataTexture(new Uint8Array(w * h * 4), w, h, RGBAFormat, UnsignedByteType);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

function writeTexture(tex: DataTexture, f: FireField, steamMax: number, alpha: Float32Array | null): void {
  const d = tex.image.data as Uint8Array;
  const n = f.nx * f.nz;
  for (let k = 0; k < n; k++) {
    d[k * 4] = Math.round(f.burn[k] * 255);
    d[k * 4 + 1] = Math.round(f.heat[k] * 255);
    d[k * 4 + 2] = Math.round(Math.min(1, f.steam[k] / steamMax) * 255);
    d[k * 4 + 3] = alpha ? Math.round(Math.min(1, alpha[k]) * 255) : 0;
  }
  tex.needsUpdate = true;
}

/** Separable box blur in place (tmp: same size scratch). */
function boxBlur(a: Float32Array, tmp: Float32Array, w: number, h: number, r: number): void {
  const n = 2 * r + 1;
  for (let j = 0; j < h; j++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += a[j * w + Math.min(w - 1, Math.max(0, i))];
    for (let i = 0; i < w; i++) {
      tmp[j * w + i] = s / n;
      s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)];
    }
  }
  for (let i = 0; i < w; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += tmp[Math.min(h - 1, Math.max(0, j)) * w + i];
    for (let j = 0; j < h; j++) {
      a[j * w + i] = s / n;
      s += tmp[Math.min(h - 1, j + r + 1) * w + i] - tmp[Math.max(0, j - r) * w + i];
    }
  }
}

function byId(stats: AreaStats[]): Map<string, AreaStats> {
  return new Map(stats.map((s) => [s.id, s]));
}

function smoothstep01(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/** Puffs for a column: the budget share, but never so few that it breaks into beads. */
function puffCount(share: number, height: number, sizeBase: number, sizeTop: number): number {
  const avg = Math.max(1, (sizeBase + sizeTop) / 2);
  return Math.max(6, Math.round(Math.max(share, (config.fire.smoke.overlap * height) / avg)));
}

function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
