/**
 * Backdrop ridgelines: 3-4 silhouette strips beyond the playable area, each
 * lighter and less saturated than the one in front (blended toward the sky
 * gradient behind it), with valley mist pooling at their bases. The biggest
 * single contributor to the look.
 */
import { BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { SKY_PARS } from '../art/glsl';
import { Noise2D } from './noise';

const vert = /* glsl */ `
attribute float aT;
varying float vT;
varying vec3 vWorld;
void main() {
  vT = aT;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const frag = /* glsl */ `
uniform vec3 uRidgeColor;
uniform vec2 uRidgeHaze;
uniform float uRidgeMist;
uniform float uLayer;
uniform float uFogGlow;
varying float vT;
varying vec3 vWorld;
${SKY_PARS}
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 sky = skyGradient(dir, uFogGlow * 0.9);
  float haze = mix(uRidgeHaze.x, uRidgeHaze.y, uLayer);
  vec3 col = mix(uRidgeColor, sky, haze);
  // Mist pools at the bases of the ridges.
  float mist = (1.0 - smoothstep(0.0, 0.75, vT)) * uRidgeMist;
  col = mix(col, sky, mist);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Ridgelines {
  readonly group = new Group();

  constructor() {
    this.group.name = 'ridgelines';
    const r = config.ridges;
    const noise = new Noise2D(r.seed);
    const n = r.radii.length;
    for (let L = 0; L < n; L++) {
      const R = r.radii[L];
      const peak = r.heights[L];
      const rough = r.roughness[L];
      const jag = r.treeJag[L] ?? 0;
      const segs = r.segments;
      const pos = new Float32Array((segs + 1) * 2 * 3);
      const t = new Float32Array((segs + 1) * 2);
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const cx = Math.cos(a);
        const sz = Math.sin(a);
        // Seamless around the circle: sample noise on a circle in noise space.
        const f = 2.2 + L * 0.6;
        const big = noise.fbm(cx * f + L * 10, sz * f, 4) * 0.5 + 0.5;
        const ridged = noise.ridged(cx * f * 2.1 + 40 + L, sz * f * 2.1, 3);
        let h = peak * (0.35 + 0.65 * Math.pow(big, 1.4)) + peak * 0.25 * rough * (ridged - 0.5);
        if (jag > 0) h += jag * Math.abs(noise.noise(cx * 900 + L, sz * 900));
        const x = cx * R;
        const z = sz * R;
        const k = i * 2;
        pos.set([x, r.baseY, z], k * 3);
        pos.set([x, h, z], (k + 1) * 3);
        t[k] = 0;
        t[k + 1] = 1;
      }
      // Normalise aT so mist sits at the visual base (y=0), not the hidden skirt.
      for (let i = 0; i <= segs; i++) {
        const top = pos[(i * 2 + 1) * 3 + 1];
        t[i * 2] = r.baseY / Math.max(top, 1);
      }
      const idx: number[] = [];
      for (let i = 0; i < segs; i++) {
        const a = i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setAttribute('aT', new BufferAttribute(t, 1));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const mat = new ShaderMaterial({
        uniforms: { ...artUniforms, uLayer: { value: n > 1 ? L / (n - 1) : 0 } },
        vertexShader: vert,
        fragmentShader: frag,
        side: 2,
        depthWrite: true,
      });
      const mesh = new Mesh(g, mat);
      mesh.name = `ridge_${L}`;
      mesh.frustumCulled = false;
      // Far layers draw first.
      mesh.renderOrder = -100 - L;
      this.group.add(mesh);
    }
  }

  /** Keep the ring centred on the camera horizontally (it is "at infinity"). */
  follow(x: number, z: number): void {
    this.group.position.set(x, 0, z);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as ShaderMaterial).dispose();
      }
    });
  }
}
