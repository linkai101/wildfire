/**
 * Flame cards: one instanced draw. Each card is a soft, procedurally
 * flickering tongue of fire (no textures) standing on the ground, turned to
 * the camera around its upright axis, leaning downwind, added on top of the
 * scene (additive) and fading into fog more gently than the land, so fire
 * glows through haze. Sites come from FireRenderer.
 */
import { Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector2 } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { NOISE_GLSL } from '../art/glsl';

export interface FlameSite {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  heat: number;
  seed: number;
}

const VERT = /* glsl */ `
attribute vec4 iPos;   // xyz base, w seed
attribute vec3 iSize;  // width, height, heat
uniform float uTime;
uniform float uSpeed;
uniform vec2 uWindDir;
uniform float uWindSpeed;
varying vec2 vUv;
varying float vSeed;
varying float vHeat;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vSeed = iPos.w;
  vHeat = iSize.z;
  float t = uTime * uSpeed;
  // Flicker: the tongue breathes in height and width.
  float f = 0.82 + 0.12 * sin(t * 7.3 + vSeed * 40.0) + 0.08 * sin(t * 13.1 + vSeed * 17.0);
  float h = iSize.y * f;
  float w = iSize.x * (0.9 + 0.1 * sin(t * 5.1 + vSeed * 23.0));
  vec3 base = iPos.xyz;
  vec3 toCam = cameraPosition - base;
  toCam.y = 0.0;
  toCam = normalize(toCam + vec3(1e-4, 0.0, 0.0));
  vec3 right = vec3(toCam.z, 0.0, -toCam.x);
  float y = position.y; // 0..1
  vec3 p = base + right * position.x * w + vec3(0.0, y * h, 0.0);
  // Lean downwind, more at the tip; a little sway.
  p.xz += (uWindDir * min(uWindSpeed, 12.0) * 0.035 + vec2(sin(t * 2.1 + vSeed * 9.0), cos(t * 1.7 + vSeed * 5.0)) * 0.05) * h * y * y;
  // Sink the base a touch so it never floats on slopes.
  p.y -= 0.12 * iSize.y;
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
uniform float uBrightness;
uniform float uBody;
uniform vec3 uCore;
uniform vec3 uMid;
uniform vec3 uTip;
uniform float uFlameFog;
uniform float uFogDensity;
uniform vec4 uSmokeHaze;
uniform vec2 uSmokeFx;
uniform vec2 uHorizonFade;
varying vec2 vUv;
varying float vSeed;
varying float vHeat;
varying vec3 vWorld;
${NOISE_GLSL}
void main() {
  float t = uTime * uSpeed;
  vec2 uv = vUv;
  float x = uv.x - 0.5;
  float y = uv.y;
  // Turbulence rising through the tongue.
  float n = stValueNoise(vec2(x * 3.2 + vSeed * 31.0, y * 2.6 - t * 2.4));
  float n2 = stValueNoise(vec2(x * 7.0 - vSeed * 11.0, y * 5.5 - t * 3.7));
  float turb = n * 0.65 + n2 * 0.35;
  // Teardrop: wide at the base, licking up to a point; noise tears the edges.
  // Round at the base, licking to a point.
  float halfW = 0.5 * pow(max(1.0 - y, 0.0), 0.8) * smoothstep(-0.15, 0.25, y) * (0.75 + 0.5 * turb);
  float d = abs(x + (turb - 0.5) * 0.25 * y) / max(halfW, 1e-3);
  float top = 1.0 - smoothstep(0.45 + 0.4 * turb, 1.0, y);
  float body = clamp(1.0 - d, 0.0, 1.0) * top * smoothstep(0.0, 0.06, y);
  if (body <= 0.01) discard;
  vec3 col = mix(uTip, uMid, smoothstep(0.08, 0.45, body));
  col = mix(col, uCore, smoothstep(0.55, 0.95, body) * (1.0 - y * 0.6));
  float a = smoothstep(0.02, 0.3, body);
  // Fog and haze: fire glows through, but fades with distance.
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag);
  float fd = dist * uFogDensity * (1.0 + uSmokeHaze.a * uSmokeFx.x);
  float fog = 1.0 - exp(-fd * fd);
  float fade = (1.0 - fog * uFlameFog) * (1.0 - smoothstep(uHorizonFade.x, uHorizonFade.y, length(toFrag.xz)));
  float af = a * fade;
  gl_FragColor = vec4(col * uBrightness * (0.6 + 0.4 * vHeat) * af, af * uBody);
}
`;

export class Flames {
  readonly mesh: Mesh;
  private geo: InstancedBufferGeometry;
  private pos: InstancedBufferAttribute;
  private size: InstancedBufferAttribute;
  private mat: ShaderMaterial;
  readonly windDir = new Vector2(1, 0);
  readonly windSpeed = { value: 0 };

  constructor() {
    const max = config.fire.flames.max;
    const quad = new PlaneGeometry(1, 1, 1, 4);
    quad.translate(0, 0.5, 0);
    this.geo = new InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setAttribute('uv', quad.getAttribute('uv'));
    this.pos = new InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.size = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.geo.setAttribute('iPos', this.pos);
    this.geo.setAttribute('iSize', this.size);
    this.geo.instanceCount = 0;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: artUniforms.uTime,
        uFogDensity: artUniforms.uFogDensity,
        uSmokeHaze: artUniforms.uSmokeHaze,
        uSmokeFx: artUniforms.uSmokeFx,
        uHorizonFade: artUniforms.uHorizonFade,
        uSpeed: { value: 1 },
        uBrightness: { value: 1 },
        uBody: { value: 0.35 },
        uCore: { value: new Color() },
        uMid: { value: new Color() },
        uTip: { value: new Color() },
        uFlameFog: { value: 0.5 },
        uWindDir: { value: this.windDir },
        uWindSpeed: this.windSpeed,
      },
      transparent: true,
      depthWrite: false,
      // Premultiplied: colour adds (glow), alpha hides only `body` of what is behind.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'fire_flames';
    this.syncConfig();
  }

  get count(): number {
    return this.geo.instanceCount;
  }

  set(sites: FlameSite[]): void {
    const n = Math.min(sites.length, this.pos.count);
    const p = this.pos.array as Float32Array;
    const s = this.size.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const f = sites[i];
      p[i * 4] = f.x;
      p[i * 4 + 1] = f.y;
      p[i * 4 + 2] = f.z;
      p[i * 4 + 3] = f.seed;
      s[i * 3] = f.width;
      s[i * 3 + 1] = f.height;
      s[i * 3 + 2] = f.heat;
    }
    this.geo.instanceCount = n;
    this.pos.clearUpdateRanges();
    this.pos.addUpdateRange(0, n * 4);
    this.pos.needsUpdate = true;
    this.size.clearUpdateRanges();
    this.size.addUpdateRange(0, n * 3);
    this.size.needsUpdate = true;
    this.mesh.visible = n > 0;
  }

  syncConfig(): void {
    const f = config.fire.flames;
    const u = this.mat.uniforms;
    u.uSpeed.value = f.speed;
    u.uBrightness.value = f.brightness;
    u.uBody.value = f.body;
    (u.uCore.value as Color).set(f.coreColor);
    (u.uMid.value as Color).set(f.midColor);
    (u.uTip.value as Color).set(f.tipColor);
    u.uFlameFog.value = f.fog;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
