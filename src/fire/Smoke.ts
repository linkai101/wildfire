/**
 * Smoke: one instanced draw of soft puffs. Every puff loops on its own clock
 * in the vertex shader (no per-frame CPU work): it rises from its emitter,
 * slowing as it climbs, widening into a column, bending downwind and
 * shearing out at the top. Puffs are lit by the sun with a fake sphere
 * normal, take the sky's fog, and glow from below where flames light them
 * (the column over a night fire). Emitters (columns, low wisps over the
 * flames, steam where fire was put out) come from FireRenderer.
 */
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { FOG_PARS, NOISE_GLSL, SKY_PARS } from '../art/glsl';

/** One emitter: `count` puffs share its settings. */
export interface SmokeEmitter {
  x: number;
  y: number;
  z: number;
  /** Rise (m) at the end of a puff's life. */
  height: number;
  /** Radius at the base (m). */
  radius: number;
  /** Seconds a puff lives. */
  life: number;
  /** Puff size (m) at the base and at the top. */
  sizeBase: number;
  sizeTop: number;
  /** 0..1 opacity. */
  density: number;
  /** 0..1 glow from flames below. */
  glow: number;
  /** 0 smoke, 1 steam (white). */
  steam: number;
  count: number;
  seed: number;
}

const VERT = /* glsl */ `
attribute vec4 iOrigin;  // xyz, w seed
attribute vec4 iShape;   // height, radius, life, puff index fraction
attribute vec4 iLook;    // sizeBase, sizeTop, density, glow
attribute float iSteam;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindSpeed;
uniform float uLean;
uniform float uGlowReach;
varying vec2 vUv;
varying float vAge;
varying float vAlpha;
varying float vGlow;
varying float vSteam;
varying float vSeed;
varying vec3 vWorld;
varying vec3 vRight;
varying vec3 vUp;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float seed = iOrigin.w + iShape.w * 17.0;
  float life = iShape.z;
  float age = fract(uTime / life + h1(seed));
  float height = iShape.x;
  float radius = iShape.y;
  // Rise fast, then slow: the column climbs and spreads.
  float rise = height * (1.0 - pow(1.0 - age, 1.3));
  float spread = radius * (1.0 + 2.2 * age) + rise * 0.12;
  // Shear out at the top, like a column hitting a stable layer.
  spread *= 1.0 + 1.6 * smoothstep(0.65, 1.0, age);
  float a = h1(seed + 3.1) * 6.2832;
  float r = spread * sqrt(h1(seed + 7.7));
  vec2 drift = uWindDir * uWindSpeed * uLean * rise * (0.6 + 0.8 * age);
  drift += vec2(sin(uTime * 0.11 + seed * 5.0), cos(uTime * 0.09 + seed * 3.0)) * spread * 0.25;
  float size = mix(iLook.x, iLook.y, pow(age, 0.75)) * (0.75 + 0.5 * h1(seed + 1.3));
  vec3 c = iOrigin.xyz + vec3(cos(a) * r + drift.x, rise + size * 0.35, sin(a) * r + drift.y);
  // Camera-facing puff, slowly turning.
  vec3 fwd = normalize(c - cameraPosition);
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)) + vec3(1e-5, 0.0, 0.0));
  vec3 up = cross(right, fwd);
  float spin = h1(seed + 9.9) * 6.2832 + uTime * (h1(seed + 4.4) - 0.5) * 0.06;
  vec2 q = vec2(cos(spin) * position.x - sin(spin) * position.y, sin(spin) * position.x + cos(spin) * position.y);
  vec3 p = c + (right * q.x + up * q.y) * size;
  vUv = uv;
  vAge = age;
  vAlpha = iLook.z * smoothstep(0.0, 0.03, age) * (1.0 - smoothstep(0.55, 1.0, age));
  // Flames light only the lower column.
  vGlow = iLook.w * exp(-rise / uGlowReach);
  vSteam = iSteam;
  vSeed = seed;
  vWorld = p;
  vRight = right;
  vUp = up;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunColor;
uniform float uSunLight;
uniform vec3 uHemiSky;
uniform float uAmbient;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uSteamColor;
uniform vec3 uGlowColor;
uniform float uGlow;
uniform float uOpacity;
uniform float uSmokeFog;
varying vec2 vUv;
varying float vAge;
varying float vAlpha;
varying float vGlow;
varying float vSteam;
varying float vSeed;
varying vec3 vWorld;
varying vec3 vRight;
varying vec3 vUp;
${SKY_PARS}
${FOG_PARS}
${NOISE_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d = length(p);
  float n = stValueNoise(p * 2.2 + vSeed * 13.0 + vec2(0.0, uTime * 0.02)) * 0.6 + stValueNoise(p * 4.7 - vSeed * 7.0) * 0.4;
  float a = (1.0 - smoothstep(0.05 + 0.4 * n, 1.0, d + (n - 0.5) * 0.35)) * vAlpha * uOpacity;
  if (a < 0.004) discard;
  // A sphere's normal under the puff, for soft sun shading.
  vec3 fwd = normalize(cross(vUp, vRight));
  vec3 nrm = normalize(vRight * p.x + vUp * p.y - fwd * sqrt(max(0.0, 1.0 - d * d)) + (n - 0.5) * 0.6 * vUp);
  float lam = clamp(dot(nrm, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
  vec3 albedo = mix(mix(uShade, uLit, lam), uSteamColor, vSteam);
  vec3 col = albedo * (uSunColor * uSunLight * (0.25 + 0.75 * lam) * 0.7 + uHemiSky * uAmbient * 0.9);
  // Flames light the column from below.
  col += uGlowColor * uGlow * vGlow * (0.55 + 0.45 * (1.0 - vUv.y)) * (1.0 - vSteam);
  vec3 fogged = applyStylisedFog(col, vWorld, cameraPosition);
  col = mix(col, fogged, uSmokeFog);
  gl_FragColor = vec4(col, a);
}
`;

export class Smoke {
  readonly mesh: Mesh;
  private geo: InstancedBufferGeometry;
  private origin: InstancedBufferAttribute;
  private shape: InstancedBufferAttribute;
  private look: InstancedBufferAttribute;
  private steam: InstancedBufferAttribute;
  private mat: ShaderMaterial;
  readonly windDir = new Vector2(1, 0);
  readonly windSpeed = { value: 0 };

  constructor() {
    const max = config.fire.smoke.max;
    const quad = new PlaneGeometry(1, 1);
    this.geo = new InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    this.origin = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.shape = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.look = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.steam = new InstancedBufferAttribute(new Float32Array(max), 1);
    this.geo.setAttribute('iOrigin', this.origin);
    this.geo.setAttribute('iShape', this.shape);
    this.geo.setAttribute('iLook', this.look);
    this.geo.setAttribute('iSteam', this.steam);
    this.geo.instanceCount = 0;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        ...artUniforms,
        uWindDir: { value: this.windDir },
        uWindSpeed: this.windSpeed,
        uLean: { value: 0 },
        uGlowReach: { value: 60 },
        uLit: { value: new Color() },
        uShade: { value: new Color() },
        uSteamColor: { value: new Color() },
        uGlowColor: { value: new Color() },
        uGlow: { value: 0 },
        uOpacity: { value: 1 },
        uSmokeFog: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'fire_smoke';
    this.syncConfig();
  }

  get count(): number {
    return this.geo.instanceCount;
  }

  /** Fill the puffs from emitters, in order, up to the budget. */
  set(emitters: SmokeEmitter[]): void {
    const max = this.origin.count;
    const o = this.origin.array as Float32Array;
    const s = this.shape.array as Float32Array;
    const l = this.look.array as Float32Array;
    const st = this.steam.array as Float32Array;
    let n = 0;
    for (const e of emitters) {
      for (let i = 0; i < e.count && n < max; i++, n++) {
        o.set([e.x, e.y, e.z, e.seed], n * 4);
        s.set([e.height, e.radius, e.life, i / Math.max(1, e.count)], n * 4);
        l.set([e.sizeBase, e.sizeTop, e.density, e.glow], n * 4);
        st[n] = e.steam;
      }
      if (n >= max) break;
    }
    this.geo.instanceCount = n;
    for (const a of [this.origin, this.shape, this.look, this.steam]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
    this.mesh.visible = n > 0;
  }

  syncConfig(): void {
    const c = config.fire.smoke;
    const u = this.mat.uniforms;
    u.uLean.value = c.lean;
    u.uGlowReach.value = c.glowReach;
    (u.uLit.value as Color).set(c.litColor);
    (u.uShade.value as Color).set(c.shadeColor);
    (u.uSteamColor.value as Color).set(c.steamColor);
    (u.uGlowColor.value as Color).set(c.glowColor);
    u.uGlow.value = c.glow;
    u.uOpacity.value = c.opacity;
    u.uSmokeFog.value = c.fog;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
