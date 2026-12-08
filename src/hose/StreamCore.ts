/**
 * The body of the water stream, in the world's flat-shaded style: a faceted
 * tube along the stream's path, rebuilt each frame. For the straight stream
 * it is a rope of water that thickens and fades as it breaks up into
 * droplets; for fog, a short widening cone of spray. Lit and fogged like the
 * smoke (WATER_SHADE_GLSL), a little more opaque at its edges as water seen
 * side on is, with a faint shimmer, and drawn after the smoke.
 */
import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { FOG_PARS, SKY_PARS } from '../art/glsl';
import { WATER_SHADE_GLSL } from './WaterSpray';

const SIDES = 6;

const VERT = /* glsl */ `
attribute float aAlpha;
varying float vA;
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normal;
  vA = aAlpha;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
varying float vA;
varying vec3 vWorld;
varying vec3 vNormal;
${SKY_PARS}
${FOG_PARS}
${WATER_SHADE_GLSL}
void main() {
  vec3 n = normalize(vNormal);
  vec3 toCam = normalize(cameraPosition - vWorld);
  vec3 col = shadeWater(n, toCam, vWorld);
  float rim = 1.0 - abs(dot(n, toCam));
  // Water seen side on is denser at its edges: clear through the middle, brighter at the rim.
  gl_FragColor = vec4(col, vA * (0.45 + 0.55 * rim * rim));
}
`;

export class StreamCore {
  readonly mesh: Mesh;
  private geo = new BufferGeometry();
  private mat: ShaderMaterial;
  private cap = 0;
  private time = 0;

  constructor() {
    const w = config.hose.water;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...artUniforms, uLit: { value: new Color(w.lit) }, uShade: { value: new Color(w.shade) }, uGlint: { value: w.glint }, uScatter: { value: w.scatter } },
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // After the smoke (3) and the mist (5), before the droplets (7).
    this.mesh.renderOrder = 6;
    this.mesh.name = 'waterStream';
    this.ensure(32);
  }

  private ensure(rings: number): void {
    if (rings <= this.cap) return;
    this.cap = Math.max(rings, this.cap * 2);
    const verts = (this.cap - 1) * SIDES * 6;
    for (const [name, size] of [['position', 3], ['normal', 3], ['aAlpha', 1]] as const) {
      this.geo.setAttribute(name, new BufferAttribute(new Float32Array(verts * size), size).setUsage(DynamicDrawUsage));
    }
  }

  /**
   * Draw the tube through `pts` (x, y, z triples), each ring with its radius
   * and opacity; fewer than two rings (or `dt` frames with nothing) hide it.
   */
  set(pts: number[], radius: number[], alpha: number[], dt: number): void {
    const n = pts.length / 3;
    if (n < 2) {
      this.mesh.visible = false;
      return;
    }
    this.time += dt;
    this.ensure(n);
    const wob = config.hose.water.core.wobble;
    // Ring vertices: a frame round each point's tangent, with a little shimmer.
    const ring: Vector3[][] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      _t.set(pts[b * 3] - pts[a * 3], pts[b * 3 + 1] - pts[a * 3 + 1], pts[b * 3 + 2] - pts[a * 3 + 2]).normalize();
      _s.crossVectors(_t, _up);
      if (_s.lengthSq() < 1e-6) _s.set(1, 0, 0);
      _s.normalize();
      _v.crossVectors(_s, _t).normalize();
      const r = radius[i];
      const sh = i === 0 ? 0 : wob * Math.sin(this.time * 23 + i * 1.7);
      const rr = (ring[i] ??= Array.from({ length: SIDES }, () => new Vector3()));
      for (let k = 0; k < SIDES; k++) {
        const ang = (k / SIDES) * Math.PI * 2 + i * 0.35;
        rr[k]
          .set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2])
          .addScaledVector(_s, Math.cos(ang) * (r + sh))
          .addScaledVector(_v, Math.sin(ang) * (r - sh));
      }
    }
    // Flat-shaded quads between rings.
    const pos = this.geo.getAttribute('position') as BufferAttribute;
    const nor = this.geo.getAttribute('normal') as BufferAttribute;
    const al = this.geo.getAttribute('aAlpha') as BufferAttribute;
    let v = 0;
    const put = (p: Vector3, nn: Vector3, a: number) => {
      pos.setXYZ(v, p.x, p.y, p.z);
      nor.setXYZ(v, nn.x, nn.y, nn.z);
      al.setX(v, a);
      v++;
    };
    for (let i = 0; i < n - 1; i++) {
      const A = ring[i], B = ring[i + 1];
      for (let k = 0; k < SIDES; k++) {
        const k2 = (k + 1) % SIDES;
        _e1.subVectors(B[k], A[k]);
        _e2.subVectors(A[k2], A[k]);
        // Outward (the ring turns from s toward v about the tangent), wound counter-clockwise seen from outside.
        _n.crossVectors(_e1, _e2).normalize();
        put(A[k], _n, alpha[i]);
        put(B[k], _n, alpha[i + 1]);
        put(A[k2], _n, alpha[i]);
        put(A[k2], _n, alpha[i]);
        put(B[k], _n, alpha[i + 1]);
        put(B[k2], _n, alpha[i + 1]);
      }
    }
    this.geo.setDrawRange(0, v);
    pos.needsUpdate = nor.needsUpdate = al.needsUpdate = true;
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

const _t = new Vector3();
const _s = new Vector3();
const _v = new Vector3();
const _up = new Vector3(0, 1, 0);
const _e1 = new Vector3();
const _e2 = new Vector3();
const _n = new Vector3();
