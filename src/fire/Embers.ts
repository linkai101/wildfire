/**
 * Embers: sparks lofted from flames near the camera, one point draw. Each
 * loops on its own clock in the vertex shader, spiralling up and downwind,
 * flickering out. Origins (flame sites) come from FireRenderer.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector2 } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';

const VERT = /* glsl */ `
attribute vec4 aOrigin; // xyz, w seed
attribute float aHeat;
uniform float uTime;
uniform float uLife;
uniform float uRise;
uniform float uSize;
uniform float uPixelRatio;
uniform vec2 uWindDir;
uniform float uWindSpeed;
varying float vA;
float h1(float n) { return fract(sin(n * 91.7) * 43758.5453); }
void main() {
  float s = aOrigin.w;
  float life = uLife * (0.6 + 0.8 * h1(s));
  float t = fract(uTime / life + h1(s + 1.0));
  float up = uRise * (0.4 + 0.9 * h1(s + 2.0)) * aHeat;
  vec3 p = aOrigin.xyz;
  float sw = t * 6.0 + s * 10.0;
  p += vec3(sin(sw) * 0.6 * t, up * pow(t, 0.8), cos(sw * 1.3) * 0.6 * t);
  p.xz += uWindDir * uWindSpeed * 0.45 * t * life;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float flick = 0.6 + 0.4 * sin(uTime * 23.0 + s * 50.0);
  vA = (1.0 - t) * smoothstep(0.0, 0.05, t) * flick;
  gl_PointSize = uSize * uPixelRatio * 10.0 / max(-mv.z, 0.5);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  gl_FragColor = vec4(uColor * (1.4 - d), vA * (1.0 - d));
}
`;

export class Embers {
  readonly points: Points;
  private geo = new BufferGeometry();
  private origin: BufferAttribute;
  private heat: BufferAttribute;
  private mat: ShaderMaterial;
  readonly windDir = new Vector2(1, 0);
  readonly windSpeed = { value: 0 };

  constructor() {
    const max = config.fire.embers.max;
    this.origin = new BufferAttribute(new Float32Array(max * 4), 4);
    this.heat = new BufferAttribute(new Float32Array(max), 1);
    // Points need a position attribute; the shader uses aOrigin.
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array(max * 3), 3));
    this.geo.setAttribute('aOrigin', this.origin);
    this.geo.setAttribute('aHeat', this.heat);
    this.geo.setDrawRange(0, 0);
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: artUniforms.uTime,
        uLife: { value: 1 },
        uRise: { value: 1 },
        uSize: { value: 1 },
        uPixelRatio: { value: 1 },
        uColor: { value: new Color() },
        uWindDir: { value: this.windDir },
        uWindSpeed: this.windSpeed,
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.name = 'fire_embers';
    this.syncConfig();
  }

  get count(): number {
    return this.geo.drawRange.count;
  }

  set pixelRatio(v: number) {
    this.mat.uniforms.uPixelRatio.value = v;
  }

  /** Origins: x, y, z, seed and heat per ember. */
  set(origins: { x: number; y: number; z: number; seed: number; heat: number }[]): void {
    const n = Math.min(origins.length, this.heat.count);
    const o = this.origin.array as Float32Array;
    const h = this.heat.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const e = origins[i];
      o[i * 4] = e.x;
      o[i * 4 + 1] = e.y;
      o[i * 4 + 2] = e.z;
      o[i * 4 + 3] = e.seed;
      h[i] = e.heat;
    }
    this.geo.setDrawRange(0, n);
    this.origin.needsUpdate = true;
    this.heat.needsUpdate = true;
    this.points.visible = n > 0;
  }

  syncConfig(): void {
    const e = config.fire.embers;
    const u = this.mat.uniforms;
    u.uLife.value = e.life;
    u.uRise.value = e.rise;
    u.uSize.value = e.size;
    (u.uColor.value as Color).set(e.color);
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
