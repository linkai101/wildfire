/**
 * Water in the air, simulated on the CPU and drawn as one point cloud:
 *  - droplets: the same gravity and drag as streamImpact (so they land where
 *    the water does its work); small, bright, shaded on the sun side with a
 *    glint; some bounce up once as splash where they land;
 *  - mist: soft, ragged puffs that slow quickly and hang, where the stream
 *    breaks up and where it lands.
 * Both are lit and fogged like the smoke (src/fire/Smoke.ts), and drawn
 * after it, so water in front of a smoke column shows through.
 */
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, NormalBlending, Points, ShaderMaterial, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { FOG_PARS, NOISE_GLSL, SKY_PARS } from '../art/glsl';
import { mulberry32 } from '../world/noise';

/** Water lit like the smoke: sun side to shade, a glint of sun, the scene's fog. `n` is a world normal, `toCam` unit. Include after SKY_PARS and FOG_PARS. */
export const WATER_SHADE_GLSL = /* glsl */ `
uniform vec3 uSunColor;
uniform float uSunLight;
uniform vec3 uHemiSky;
uniform float uAmbient;
uniform vec3 uLit;
uniform vec3 uShade;
uniform float uGlint;
uniform float uScatter;
vec3 shadeWater(vec3 n, vec3 toCam, vec3 world) {
  float lam = clamp(dot(n, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
  vec3 albedo = mix(uShade, uLit, lam);
  vec3 col = albedo * (uSunColor * uSunLight * (0.3 + 0.7 * lam) * 0.7 + uHemiSky * uAmbient * 0.95);
  // The sun caught in the water: a warm glint toward the light.
  float g = pow(max(dot(reflect(-uSunDir, n), toCam), 0.0), 18.0);
  col += uSunColor * uGlint * g;
  // Looking toward the sun, light comes through the water: backlit spray glows warm.
  col += uSunColor * uSunLight * uScatter * pow(max(dot(-toCam, uSunDir), 0.0), 6.0);
  return applyStylisedFog(col, world, cameraPosition);
}
`;

const VERT = /* glsl */ `
attribute float aAlpha;
attribute float aGrow;
attribute float aSeed;
uniform float uSize;
uniform float uScale;
uniform vec2 uNear;
varying float vA;
varying float vSeed;
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  // Fade out close to the camera, so nothing fills the view.
  vA = aAlpha * smoothstep(uNear.x, uNear.y, -mv.z);
  vSeed = aSeed;
  vWorld = wp.xyz;
  gl_PointSize = aAlpha > 0.0 ? max(1.5, uSize * aGrow * (0.75 + 0.5 * aSeed) * uScale / max(-mv.z, 0.2)) : 0.0;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uSoft;
varying float vA;
varying float vSeed;
varying vec3 vWorld;
${SKY_PARS}
${FOG_PARS}
${NOISE_GLSL}
${WATER_SHADE_GLSL}
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  c.y = -c.y;
  // Mist puffs have ragged, painterly edges; droplets are round.
  float n = uSoft > 0.0 ? stValueNoise(c * 2.4 + vSeed * 17.0) - 0.5 : 0.0;
  float d = length(c) + n * 0.45 * uSoft;
  if (d > 1.0) discard;
  vec3 toCam = normalize(cameraPosition - vWorld);
  vec3 nrm = normalize(uRight * c.x + uUp * c.y + toCam * sqrt(max(0.0, 1.0 - min(1.0, dot(c, c)))));
  vec3 col = shadeWater(nrm, toCam, vWorld);
  float edge = uSoft > 0.0 ? 1.0 - smoothstep(0.2, 1.0, d) : 1.0 - d * d * d * d;
  gl_FragColor = vec4(col, vA * edge);
}
`;

export interface SprayLook {
  max: number;
  size: number;
  grow: number;
  opacity: number;
  life: number;
  /** Share of landing droplets that bounce up as splash (droplets only). */
  splash?: number;
}

export class WaterSpray {
  readonly points: Points;
  private geo = new BufferGeometry();
  private mat: ShaderMaterial;
  private pos: Float32Array;
  private alpha: Float32Array;
  private grow: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private floor: Float32Array;
  /** Age at which each droplet shows (hidden inside the stream's core until then). */
  private show: Float32Array;
  private splashed: Uint8Array;
  private next = 0;
  private carry = 0;
  private rnd: () => number;
  readonly max: number;

  /** `look`: config.hose.water.spray or .mist; `soft`: draw ragged puffs (mist). */
  constructor(
    private look: SprayLook,
    private soft: boolean,
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
    this.max = look.max;
    this.pos = new Float32Array(this.max * 3);
    this.alpha = new Float32Array(this.max);
    this.grow = new Float32Array(this.max).fill(1);
    this.vel = new Float32Array(this.max * 3);
    this.age = new Float32Array(this.max).fill(1e9);
    this.life = new Float32Array(this.max).fill(1);
    this.floor = new Float32Array(this.max);
    this.show = new Float32Array(this.max);
    this.splashed = new Uint8Array(this.max);
    const seeds = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) seeds[i] = this.rnd();
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new BufferAttribute(this.alpha, 1).setUsage(DynamicDrawUsage));
    this.geo.setAttribute('aGrow', new BufferAttribute(this.grow, 1).setUsage(DynamicDrawUsage));
    this.geo.setAttribute('aSeed', new BufferAttribute(seeds, 1));
    const w = config.hose.water;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        ...artUniforms,
        uSize: { value: look.size },
        uScale: { value: 600 },
        uRight: { value: new Vector3(1, 0, 0) },
        uUp: { value: new Vector3(0, 1, 0) },
        uSoft: { value: soft ? 1 : 0 },
        uLit: { value: new Color(w.lit) },
        uShade: { value: new Color(w.shade) },
        uGlint: { value: soft ? w.glint * 0.15 : w.glint },
        uScatter: { value: w.scatter },
        uNear: { value: new Vector2(...(soft ? w.mistNearFade : w.nearFade)) },
      },
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    // After the smoke (3) and flames: water in front of a column shows through it.
    this.points.renderOrder = soft ? 5 : 7;
    this.points.name = soft ? 'waterMist' : 'waterSpray';
  }

  /** Per frame: point sizes for the viewport, and the camera's axes for the droplets' shading. */
  setView(camera: PerspectiveCamera, viewportHeightPx: number): void {
    const u = this.mat.uniforms;
    u.uScale.value = viewportHeightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
    u.uRight.value.setFromMatrixColumn(camera.matrixWorld, 0);
    u.uUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
    u.uSize.value = this.look.size;
  }

  /**
   * Emit for `dt` seconds at `rate` per second times `strength` (0..1): from
   * `origin` along unit `dir` at `speed` m/s in a cone of `spreadDeg`, dying
   * at height `floorY` (or after `maxLife` s: where its water meets
   * something solid); each shows from age `showAt` s.
   */
  emit(dt: number, rate: number, origin: Vector3, dir: Vector3, speed: number, spreadDeg: number, strength: number, floorY: number, showAt = 0, maxLife = Infinity): void {
    this.carry += rate * strength * dt;
    const n = Math.floor(this.carry);
    this.carry -= n;
    if (n <= 0) return;
    // A basis around the stream for the cone.
    _u.set(0, 1, 0).cross(dir);
    if (_u.lengthSq() < 1e-6) _u.set(1, 0, 0);
    _u.normalize();
    _w.crossVectors(dir, _u).normalize();
    const spread = (spreadDeg * Math.PI) / 180;
    for (let j = 0; j < n; j++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const r = Math.sqrt(this.rnd()) * Math.tan(spread);
      const a = this.rnd() * Math.PI * 2;
      _d.copy(dir).addScaledVector(_u, Math.cos(a) * r).addScaledVector(_w, Math.sin(a) * r).normalize();
      const sp = speed * (0.88 + 0.24 * this.rnd());
      // Spread births over the step so the stream is continuous.
      const back = this.rnd() * dt;
      this.pos[i * 3] = origin.x + _d.x * sp * back;
      this.pos[i * 3 + 1] = origin.y + _d.y * sp * back;
      this.pos[i * 3 + 2] = origin.z + _d.z * sp * back;
      this.vel[i * 3] = _d.x * sp;
      this.vel[i * 3 + 1] = _d.y * sp;
      this.vel[i * 3 + 2] = _d.z * sp;
      this.age[i] = back;
      this.life[i] = Math.min(maxLife, this.look.life * (0.8 + 0.4 * this.rnd()));
      this.floor[i] = floorY;
      this.show[i] = showAt * (0.85 + 0.3 * this.rnd());
      this.splashed[i] = 0;
    }
  }

  /** Advance everything in the air (each frame) with this drag and gravity. */
  update(dt: number, drag: number, gravity: number): void {
    const k = Math.max(0, 1 - drag * dt);
    const splash = this.look.splash ?? 0;
    const s = this.look;
    for (let i = 0; i < this.max; i++) {
      if (this.age[i] >= this.life[i]) {
        this.alpha[i] = 0;
        continue;
      }
      this.age[i] += dt;
      const o = i * 3;
      this.vel[o] *= k;
      this.vel[o + 2] *= k;
      this.vel[o + 1] = this.vel[o + 1] * k - gravity * dt;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      if (this.pos[o + 1] <= this.floor[i]) {
        if (!this.splashed[i] && this.rnd() < splash) {
          // Bounce up as a little splash, short-lived.
          this.splashed[i] = 1;
          this.pos[o + 1] = this.floor[i] + 0.02;
          this.vel[o] = (this.rnd() - 0.5) * 2.4;
          this.vel[o + 1] = 1 + this.rnd() * 1.6;
          this.vel[o + 2] = (this.rnd() - 0.5) * 2.4;
          this.life[i] = this.age[i] + 0.5;
        } else if (this.soft) {
          // Mist rests on the ground and fades.
          this.pos[o + 1] = this.floor[i];
          this.vel[o + 1] = 0;
        } else {
          this.age[i] = this.life[i];
          this.alpha[i] = 0;
          continue;
        }
      }
      const t = this.age[i] / this.life[i];
      // Grows as it flies (the stream breaking up; mist spreading), and fades out; mist fades in too.
      const flown = Math.min(1, this.age[i] / (this.soft ? this.life[i] : 0.6));
      this.grow[i] = 1 + (s.grow - 1) * (this.soft ? Math.sqrt(flown) : flown);
      const appear = this.show[i] > 0 ? Math.min(1, Math.max(0, (this.age[i] - this.show[i]) / (this.show[i] * 0.5))) : 1;
      const fadeIn = this.soft ? Math.min(1, this.age[i] / 0.15) : 1;
      this.alpha[i] = s.opacity * appear * fadeIn * (this.splashed[i] ? 0.6 : 1) * (1 - t * t) * (this.soft ? 1 : 1 - 0.35 * flown);
    }
    (this.geo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aAlpha') as BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aGrow') as BufferAttribute).needsUpdate = true;
  }

  /** Any droplet in the air. */
  get active(): boolean {
    for (let i = 0; i < this.max; i++) if (this.age[i] < this.life[i]) return true;
    return false;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

const _u = new Vector3();
const _w = new Vector3();
const _d = new Vector3();
