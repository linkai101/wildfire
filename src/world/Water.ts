/**
 * Painterly lake. A smooth surface (regular grid over the lake, triangles on
 * dry land dropped) shaded like the rest of the scene: flat-ish colour with
 * soft painted variation rather than geometry.
 *  - body colour: shallow -> deep by depth, shifted by broad colour patches
 *  - brush strokes: long, stretched noise dabs (along `strokeAngle`) that
 *    lift some streaks toward the reflected sky, as a painter would lay
 *    horizontal strokes across still water
 *  - reflection: sky gradient along the reflected view ray with a gentle
 *    ripple and Fresnel; the sun's glint lands only on the strokes
 *  - shore: a soft lighter rim and a breathing foam line
 *  - the whole surface bobs gently (two slow sines); the terrain clips its
 *    edge, so the waterline creeps up and down the shore
 */
import { BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial } from 'three';
import { config } from '../config';
import { artUniforms } from '../art/uniforms';
import { FOG_PARS, NOISE_GLSL, SKY_PARS } from '../art/glsl';
import { hexToLinear } from '../art/color';
import type { WorldFields } from './fields';

const vert = /* glsl */ `
uniform float uTime;
uniform vec2 uBob; // amplitude (m), period (s)
attribute float aDepth;
varying float vDepth;
varying vec3 vWorld;
void main() {
  float w = 6.2831853 / max(uBob.y, 0.1);
  float bob = uBob.x * (0.7 * sin(uTime * w) + 0.3 * sin(uTime * w * 1.63 + 1.3));
  vDepth = aDepth + bob;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += bob;
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const frag = /* glsl */ `
uniform float uTime;
uniform vec3 uSunColor;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uHemiSky;
uniform float uAmbient;
uniform float uSunLight;
uniform float uFoamLightRef;
uniform vec4 uWater;   // rippleScale, rippleSpeed, foamWidth, shallowDepth
uniform vec2 uWater2;  // fresnelPower, glitter
uniform vec4 uStroke;  // length scale, width scale, angle, drift speed
uniform vec4 uStroke2; // contrast, sky lift, value lift, patch amount
uniform vec2 uStroke3; // patch scale, rim width
varying float vDepth;
varying vec3 vWorld;
${SKY_PARS}
${FOG_PARS}
${NOISE_GLSL}
void main() {
  vec3 toFrag = vWorld - cameraPosition;
  vec3 V = normalize(toFrag);
  float t = uTime;

  // Brush strokes: noise stretched along the stroke direction, drifting slowly.
  float ca = cos(uStroke.z), sa = sin(uStroke.z);
  vec2 q = vec2(ca * vWorld.x + sa * vWorld.z, -sa * vWorld.x + ca * vWorld.z);
  vec2 sp = vec2((q.x + t * uStroke.w) * uStroke.x, q.y * uStroke.y);
  float s1 = stValueNoise(sp);
  float s2 = stValueNoise(sp * vec2(1.9, 2.3) + 7.3);
  float strokes = s1 * 0.65 + s2 * 0.35;
  // Paint has edges: push the noise toward two values with soft boundaries.
  float dab = smoothstep(0.5 - uStroke2.x, 0.5 + uStroke2.x, strokes);

  // A gentle ripple for the reflection; no visible geometry.
  vec2 p = vWorld.xz * uWater.x;
  float r1 = stValueNoise(p + vec2(t, t * 0.7) * uWater.y);
  float r2 = stValueNoise(p * 2.3 - vec2(t * 0.8, -t * 0.5) * uWater.y);
  vec3 N = normalize(vec3((r1 - 0.5) * 0.05 + (r2 - 0.5) * 0.025, 1.0, (r2 - 0.5) * 0.05 - (r1 - 0.5) * 0.02));
  vec3 R = reflect(V, N);
  R.y = abs(R.y);
  vec3 sky = skyGradient(R, 0.6);

  // Body: depth gradient, nudged by broad colour patches.
  float patchN = stFbm(vWorld.xz / uStroke3.x) - 0.5;
  float depthT = clamp(smoothstep(0.0, uWater.w, vDepth) + patchN * uStroke2.w, 0.0, 1.0);
  vec3 body = mix(uShallow, uDeep, depthT);

  float fres = pow(1.0 - max(dot(-V, N), 0.0), uWater2.x);
  float reflectAmt = clamp(0.2 + fres * 0.7 + dab * uStroke2.y, 0.0, 1.0);
  vec3 col = mix(body, sky, reflectAmt);
  col *= 1.0 + (dab - 0.5) * uStroke2.z;

  // Sun glint only on the strokes, as soft dabs of light.
  float g = pow(max(dot(R, uSunDir), 0.0), 60.0);
  col += uSunColor * g * uWater2.y * smoothstep(0.55, 0.85, strokes);

  // Shore: a lighter rim in the shallows, then a soft breathing foam line. Foam is a matte surface:
  // lit by the sky and the sun (the moon at night), full colour from golden-hour light up.
  vec3 light = uHemiSky * uAmbient + uSunColor * uSunLight * max(uSunDir.y, 0.0);
  vec3 foamCol = uFoam * min(light / uFoamLightRef, vec3(1.0));
  col = mix(col, mix(col, foamCol, 0.35), 1.0 - smoothstep(0.0, uStroke3.y, vDepth));
  float foam = 1.0 - smoothstep(0.0, uWater.z, vDepth + 0.04 * sin(t * 1.3 + vWorld.x * 0.3));
  col = mix(col, foamCol, foam * 0.8);
  col = applyStylisedFog(col, vWorld, cameraPosition);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Water {
  readonly mesh: Mesh | null = null;

  constructor(fields: WorldFields) {
    const s = fields.sampler;
    if (!s.lake || s.waterLevel === null) return;
    const lake = s.lake;
    const wl = s.waterLevel;
    const w = config.water;
    // Regular grid over the lake plus a little past the shore.
    const step = w.gridSize;
    const pad = step * 2;
    const x0 = lake.minX + lake.margin - pad;
    const z0 = lake.minZ + lake.margin - pad;
    const nx = Math.ceil((lake.maxX - lake.margin + pad - x0) / step) + 1;
    const nz = Math.ceil((lake.maxZ - lake.margin + pad - z0) / step) + 1;
    const pos = new Float32Array(nx * nz * 3);
    const depth = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = x0 + i * step;
        const z = z0 + j * step;
        pos.set([x, wl, z], k * 3);
        depth[k] = s.waterDepth(x, z);
      }
    const idx: number[] = [];
    // Keep a margin of triangles past the shore: the terrain hides them, and
    // they are there when the water bobs up.
    const dry = -Math.max(w.bobAmount * 2, 0.3) - 0.5;
    const tri = (a: number, b: number, c: number) => {
      if (depth[a] < dry && depth[b] < dry && depth[c] < dry) return;
      idx.push(a, b, c);
    };
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i;
        tri(a, a + nx, a + 1);
        tri(a + 1, a + nx, a + nx + 1);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aDepth', new BufferAttribute(depth, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();

    const pal = fields.biome.palette;
    const mat = new ShaderMaterial({
      uniforms: {
        ...artUniforms,
        uDeep: { value: new Color().fromArray(hexToLinear(pal.waterDeep)) },
        uShallow: { value: new Color().fromArray(hexToLinear(pal.waterShallow)) },
        uFoam: { value: new Color().fromArray(hexToLinear(pal.foam)) },
        uFoamLightRef: { value: 1 },
        uWater: { value: [0, 0, 0, 0] },
        uWater2: { value: [0, 0] },
        uStroke: { value: [0, 0, 0, 0] },
        uStroke2: { value: [0, 0, 0, 0] },
        uStroke3: { value: [1, 1] },
        uBob: { value: [0, 1] },
      },
      vertexShader: vert,
      fragmentShader: frag,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.name = 'lake';
    this.syncConfig();
  }

  /** Re-read config.water (tuning panel). */
  syncConfig(): void {
    if (!this.mesh) return;
    const w = config.water;
    const u = (this.mesh.material as ShaderMaterial).uniforms;
    u.uWater.value = [w.rippleScale, w.rippleSpeed, w.foamWidth, w.shallowDepth];
    u.uWater2.value = [w.fresnelPower, w.glitter];
    u.uStroke.value = [1 / w.strokeLength, 1 / w.strokeWidth, w.strokeAngle, w.strokeDrift];
    u.uStroke2.value = [w.strokeSoftness, w.strokeSkyLift, w.strokeValue, w.patchAmount];
    u.uStroke3.value = [w.patchScale, w.rimWidth];
    u.uBob.value = [w.bobAmount, w.bobPeriod];
    u.uFoamLightRef.value = w.foamLightRef;
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    (this.mesh?.material as ShaderMaterial | undefined)?.dispose();
  }
}
