/**
 * Far-distance tree cards ("impostors") rendered from the kit models
 * themselves: one orthographic side view per model into a small texture,
 * drawn as a camera-facing card by the stylised billboard material.
 *
 * The bake stores albedo (palette tint x kit texture x baked AO) with a
 * little shading from the normals so canopies keep their volume; the
 * billboard material does the scene lighting, fog and LOD fade.
 */
import {
  BufferAttribute,
  Color,
  DoubleSide,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  LinearMipmapLinearFilter,
  WebGLRenderTarget,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { config } from '../../config';
import { kitCutouts, styleKey } from './manifest';
import type { KitLibrary, KitModel } from './KitLibrary';

export interface Impostor {
  texture: Texture;
  /** Card in model space: base at y = 0, facing +Z, with white vertex colour. */
  geometry: BufferGeometry;
  dispose(): void;
}

const VERT = /* glsl */ `
attribute vec3 color;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vNormal;
void main() {
  vUv = uv;
  vColor = color;
  vNormal = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform vec3 uTint;
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uMapColor;
uniform float uAlphaTest;
uniform vec2 uShade;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vNormal;
void main() {
  vec4 tex = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(1.0);
  if (tex.a < uAlphaTest) discard;
  vec3 c = uTint * vColor * mix(vec3(1.0), tex.rgb, uMapColor);
  // Lighter tops, darker undersides: the card itself is lit flat.
  c *= mix(uShade.x, uShade.y, normalize(vNormal).y * 0.5 + 0.5);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}
`;

const _clear = new Color();

/** Horizontal half-width of a model (largest |x| or |z|). */
export function kitHalfWidth(model: KitModel): number {
  let r = 0;
  for (const p of model.parts) {
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) r = Math.max(r, Math.abs(pos.getX(i)), Math.abs(pos.getZ(i)));
  }
  return r;
}

export function bakeImpostor(renderer: WebGLRenderer, lib: KitLibrary, model: KitModel): Impostor {
  const k = config.kit;
  const size = k.impostor.size;
  const hw = kitHalfWidth(model);
  const h = model.height;

  const scene = new Scene();
  const mats: ShaderMaterial[] = [];
  for (const part of model.parts) {
    const style = k.materials[styleKey(model.name, part.material)] ?? { tint: '#FFFFFF', mapColor: 1 };
    const map = lib.textures.get(part.material) ?? null;
    const cut = kitCutouts.has(part.material);
    const mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: DoubleSide,
      uniforms: {
        uTint: { value: new Color(style.tint) },
        uMap: { value: map },
        uHasMap: { value: map ? 1 : 0 },
        uMapColor: { value: style.mapColor },
        uAlphaTest: { value: cut ? k.alphaTest : 0 },
        uShade: { value: [k.impostor.shadeLow, k.impostor.shadeHigh] },
      },
    });
    mats.push(mat);
    scene.add(new Mesh(part.geometry, mat));
  }

  // Side view, model fills the target. Card UVs map straight onto it.
  const cam = new OrthographicCamera(-hw, hw, h, 0, 0.1, hw * 4 + 10);
  cam.position.set(0, 0, hw * 2 + 5);
  cam.updateMatrixWorld();

  // Texel aspect follows the model: width `size`, height in proportion.
  const height = Math.min(size * 2, Math.max(64, Math.round((size * h) / Math.max(2 * hw, 1e-3))));
  const target = new WebGLRenderTarget(size, height, {
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    colorSpace: SRGBColorSpace,
  });

  // Clear to the foliage colour at zero alpha, so mip edges do not darken.
  const prevTarget = renderer.getRenderTarget();
  const prevAlpha = renderer.getClearAlpha();
  renderer.getClearColor(_clear);
  const prevColor = _clear.clone();
  const leaf = model.parts.find((p) => kitCutouts.has(p.material));
  const leafTint = leaf ? (k.materials[styleKey(model.name, leaf.material)]?.tint ?? '#556633') : '#556633';
  renderer.setRenderTarget(target);
  renderer.setClearColor(leafTint, 0);
  renderer.clear(true, true, false);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  for (const m of mats) m.dispose();

  const geometry = new PlaneGeometry(2 * hw, h);
  geometry.translate(0, h / 2, 0);
  const n = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));

  return {
    texture: target.texture,
    geometry,
    dispose: () => {
      target.dispose();
      geometry.dispose();
    },
  };
}
