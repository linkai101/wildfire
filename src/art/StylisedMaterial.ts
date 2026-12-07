/**
 * The one stylised material factory. Extends MeshLambertMaterial via
 * onBeforeCompile with:
 *  - vertex colours (gradients baked by the builders); image textures only as
 *    optional cut-out cards (kit leaves, petals) whose colour can be mixed out
 *  - half-Lambert wrap lighting from the sun + hemisphere ambient
 *  - shadowed/unlit areas tinted violet-teal by uShadowTint (never black)
 *  - a soft rim term from the low sun
 *  - the colour-fog patch (sky gradient along the view ray, height fog, haze)
 *  - up to LOCAL_LIGHTS small local lights (a desk lamp), wrap-lit, no shadows
 *  - optional see-through surfaces (window glass): `opacity`
 *  - optional wind sway (vertex attribute aSway), camera-facing billboards,
 *    distance normal flattening, and dithered LOD crossfade bands
 */
import {
  DoubleSide,
  FrontSide,
  MeshDepthMaterial,
  MeshLambertMaterial,
  RGBADepthPacking,
  Vector4,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { artUniforms, LOCAL_LIGHTS } from './uniforms';
import { DITHER_GLSL, FOG_PARS, SKY_PARS } from './glsl';

export interface StylisedOptions {
  /** Sway by wind; geometry must carry an `aSway` attribute (0 at base, 1 at tips). */
  wind?: boolean;
  /** Turn each instance to face the camera around Y (silhouette cards). */
  billboard?: boolean;
  /** Flatten normals toward "up" with distance (foliage). */
  flatten?: boolean;
  /** Visible distance band with dithered crossfade at each end. */
  lod?: { near: number | null; far: number | null; fade: number };
  doubleSided?: boolean;
  /** Double-sided surfaces keep their authored normal on back faces (grass, cards). */
  noFlip?: boolean;
  /** Skip lighting entirely (emissive-like surfaces such as windows at night). */
  unlit?: boolean;
  /** See-through (window glass): this opacity, drawn after the opaque world without writing depth. */
  opacity?: number;
  /** Cut-out texture: alpha always applies, colour by `mapColor`. */
  map?: Texture;
  /** Discard below this alpha (with `map`). */
  alphaTest?: number;
  /**
   * Pull the depth toward the camera by this fraction of the distance (the
   * screen position is unchanged): draped ribbons such as roads then win over
   * coarse terrain between their vertices. Edit `depthPull.value` later.
   */
  depthPull?: number;
}

export interface StylisedMaterialHandle {
  material: MeshLambertMaterial;
  depth: MeshDepthMaterial;
  /** Per-material LOD band (near, far, fade, unused); edit in place. */
  lod: Vector4;
  /** 0 = the map is only a cut-out, 1 = full map colour; edit `.value`. */
  mapColor: { value: number };
  /** Alpha gain per mip level, so cut-out cards keep their coverage at distance. */
  mapMipBoost: { value: number };
  /** Multiplies the global wind sway for this material (e.g. calmer grass); edit `.value`. */
  windScale: { value: number };
  /** See StylisedOptions.depthPull; edit `.value`. */
  depthPull: { value: number };
}

const VERT_PARS = /* glsl */ `
uniform float uTime;
uniform vec3 uWind;
uniform float uWindScale;
uniform vec3 uCamPos;
uniform vec3 uFlatten;
uniform vec4 uLod;
uniform float uDepthPull;
varying vec3 vStWorld;
varying vec2 vStLod;
#ifdef ST_WIND
attribute float aSway;
#endif
`;

const VERT_PROJECT = /* glsl */ `
vec4 stWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  stWp = instanceMatrix * stWp;
#endif
stWp = modelMatrix * stWp;
#if defined(ST_BILLBOARD) || defined(ST_LOD)
  #ifdef USE_INSTANCING
    vec3 stCenter = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float stScale = length((modelMatrix * instanceMatrix)[1].xyz);
  #else
    vec3 stCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float stScale = length(modelMatrix[1].xyz);
  #endif
#endif
#ifdef ST_BILLBOARD
  vec3 stToCam = uCamPos - stCenter;
  stToCam.y = 0.0;
  stToCam = normalize(stToCam + vec3(1e-4, 0.0, 0.0));
  vec3 stRight = vec3(stToCam.z, 0.0, -stToCam.x);
  stWp = vec4(stCenter + (stRight * transformed.x + vec3(0.0, transformed.y, 0.0) + stToCam * transformed.z) * stScale, 1.0);
  #if !defined(ST_DEPTH) && !defined(FLAT_SHADED)
    vNormal = normalize((viewMatrix * vec4(normalize(stToCam * 0.9 + vec3(0.0, 0.35, 0.0)), 0.0)).xyz);
  #endif
#endif
#ifdef ST_WIND
  float stPhase = uTime * uWind.y + dot(stWp.xz, vec2(0.031, 0.027));
  float stGust = 1.0 + uWind.z * sin(uTime * uWind.y * 0.37 + stWp.x * 0.004 + stWp.z * 0.003);
  stWp.xz += vec2(sin(stPhase), cos(stPhase * 1.3) * 0.6) * uWind.x * uWindScale * stGust * aSway;
#endif
vStWorld = stWp.xyz;
#ifdef ST_LOD
  float stD = distance(stCenter.xz, uCamPos.xz);
  float stTn = uLod.x < 0.0 ? 1.0 : clamp((stD - uLod.x) / uLod.z + 0.5, 0.0, 1.0);
  float stTf = uLod.y < 0.0 ? 0.0 : clamp((stD - uLod.y) / uLod.z + 0.5, 0.0, 1.0);
  vStLod = vec2(stTn, stTf);
#else
  vStLod = vec2(1.0, 0.0);
#endif
#if defined(ST_FLATTEN) && !defined(ST_DEPTH) && !defined(FLAT_SHADED)
  float stFl = smoothstep(uFlatten.x, uFlatten.y, distance(stWp.xyz, uCamPos)) * uFlatten.z;
  vec3 stUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vNormal = normalize(mix(vNormal, stUpV, stFl));
#endif
vec4 mvPosition = viewMatrix * stWp;
gl_Position = projectionMatrix * mvPosition;
#ifdef ST_DEPTH_PULL
  vec4 stPulled = projectionMatrix * vec4(mvPosition.xyz * (1.0 - uDepthPull), 1.0);
  gl_Position.z = stPulled.z / stPulled.w * gl_Position.w;
#endif
#ifdef ST_LOD
  if (stTn <= 0.0 || stTf >= 1.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
#endif
`;

// Mipmaps average alpha toward zero, so alpha-tested cards thin out into
// speckle at distance; scaling alpha by the mip level keeps their coverage.
const MIP_ALPHA_GLSL = /* glsl */ `
float stMipAlpha(float a, vec2 uv) {
  vec2 sz = vec2(textureSize(map, 0));
  vec2 dx = dFdx(uv * sz);
  vec2 dy = dFdy(uv * sz);
  float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  return a * (1.0 + mip * uMapMipBoost);
}
`;

/** Inserted after map_pars_fragment, where the \`map\` sampler is declared. */
const MAP_HELPERS = `#ifdef USE_MAP\n${MIP_ALPHA_GLSL}\n#endif`;

const FRAG_PARS = /* glsl */ `
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform float uAmbient;
uniform vec3 uShadowTint;
uniform float uShadowTintAmt;
uniform float uWrap;
uniform vec2 uRim;
uniform float uMapColor;
uniform float uMapMipBoost;
uniform vec4 uLocalPos[${LOCAL_LIGHTS}];
uniform vec3 uLocalColor[${LOCAL_LIGHTS}];
varying vec3 vStWorld;
varying vec2 vStLod;
${SKY_PARS}
${FOG_PARS}
${DITHER_GLSL}
`;

// Map: alpha always, colour mixed in by uMapColor (tint comes from material.color).
const FRAG_MAP = /* glsl */ `
#ifdef USE_MAP
  vec4 stTex = texture2D(map, vMapUv);
  diffuseColor.rgb *= mix(vec3(1.0), stTex.rgb, uMapColor);
  diffuseColor.a *= stMipAlpha(stTex.a, vMapUv);
#endif
`;

const FRAG_LOD_DISCARD = /* glsl */ `
#ifdef ST_LOD
  float stB = stBayer4(gl_FragCoord.xy);
  if (vStLod.x <= stB || vStLod.y > stB) discard;
#endif
`;

const FRAG_LIGHTS = /* glsl */ `
vec3 stN = normalize(normal);
#ifdef ST_NOFLIP
  stN = normalize(vNormal);
#endif
vec3 stV = normalize(vViewPosition);
float stShadow = 1.0;
vec3 stL = vec3(0.0, 1.0, 0.0);
vec3 stSun = vec3(0.0);
#if NUM_DIR_LIGHTS > 0
  stL = directionalLights[0].direction;
  stSun = directionalLights[0].color;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow stDls = directionalLightShadows[0];
    stShadow = receiveShadow ? getShadow(directionalShadowMap[0], stDls.shadowMapSize, stDls.shadowIntensity, stDls.shadowBias, stDls.shadowRadius, vDirectionalShadowCoord[0]) : 1.0;
  #endif
#endif
float stNdl = dot(stN, stL);
float stWrapNL = clamp((stNdl + uWrap) / (1.0 + uWrap), 0.0, 1.0);
float stLit = stWrapNL * stShadow;
// "In shade": cast shadow, or turned away from the sun. Drives the violet tint.
float stShade = 1.0 - min(stShadow, smoothstep(-0.3, 0.12, stNdl));
vec3 stUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
float stHemi = dot(stN, stUpV) * 0.5 + 0.5;
vec3 stAmb = mix(uHemiGround, uHemiSky, stHemi) * uAmbient;
float stRim = pow(1.0 - clamp(dot(stN, stV), 0.0, 1.0), uRim.y);
stRim *= uRim.x * (0.3 + 0.7 * clamp(dot(-stV, stL), 0.0, 1.0)) * mix(0.25, 1.0, stShadow);
#ifdef ST_UNLIT
  reflectedLight.indirectDiffuse += diffuseColor.rgb;
#else
  reflectedLight.directDiffuse += diffuseColor.rgb * stSun * (stLit + stRim);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * stAmb;
  // Local lights: a smooth falloff to their reach, wrapped like the sun; what they light is not "in shade".
  vec3 stLocal = vec3(0.0);
  for (int i = 0; i < ${LOCAL_LIGHTS}; i++) {
    vec4 stLp = uLocalPos[i];
    if (stLp.w <= 0.0) continue;
    vec3 stD = stLp.xyz - vStWorld;
    float stF = clamp(1.0 - length(stD) / stLp.w, 0.0, 1.0);
    vec3 stLv = normalize((viewMatrix * vec4(stD, 0.0)).xyz);
    stLocal += uLocalColor[i] * stF * stF * clamp(dot(stN, stLv) * 0.5 + 0.5, 0.0, 1.0);
  }
  reflectedLight.directDiffuse += diffuseColor.rgb * stLocal;
  stShade *= 1.0 - clamp(dot(stLocal, vec3(0.3333)), 0.0, 1.0);
#endif
`;

// Shadowed areas take the hue of uShadowTint at their own luminance: violet, never black.
const FRAG_SHADOW_TINT = /* glsl */ `
#ifndef ST_UNLIT
{
  vec3 stTintHue = uShadowTint / max(dot(uShadowTint, vec3(0.3333)), 1e-3);
  float stLum = dot(outgoingLight, vec3(0.3333));
  outgoingLight = mix(outgoingLight, stTintHue * stLum, stShade * uShadowTintAmt * 0.6);
}
#endif
`;

const FRAG_FOG = /* glsl */ `
gl_FragColor.rgb = applyStylisedFog(gl_FragColor.rgb, vStWorld, cameraPosition);
`;

function definesFor(o: StylisedOptions, depth: boolean): Record<string, string> {
  const d: Record<string, string> = {};
  if (o.wind) d.ST_WIND = '';
  if (o.billboard) d.ST_BILLBOARD = '';
  if (o.flatten) d.ST_FLATTEN = '';
  if (o.lod) d.ST_LOD = '';
  if (o.unlit) d.ST_UNLIT = '';
  if (o.billboard || o.noFlip) d.ST_NOFLIP = '';
  if (o.depthPull !== undefined && !depth) d.ST_DEPTH_PULL = '';
  if (depth) d.ST_DEPTH = '';
  return d;
}

function patchVertex(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
    .replace('#include <project_vertex>', VERT_PROJECT)
    .replace('#include <worldpos_vertex>', 'vec4 worldPosition = stWp;');
}

export function createStylisedMaterial(opts: StylisedOptions = {}): StylisedMaterialHandle {
  const lod = new Vector4(opts.lod?.near ?? -1, opts.lod?.far ?? -1, Math.max(opts.lod?.fade ?? 1, 0.001), 0);
  const lodUniform = { value: lod };
  const mapColor = { value: 1 };
  const mapMipBoost = { value: 0 };
  const windScale = { value: 1 };
  const depthPull = { value: opts.depthPull ?? 0 };
  const defs = definesFor(opts, false);
  const key = `styl:${Object.keys(defs).sort().join(',')}`;

  const material = new MeshLambertMaterial({
    vertexColors: true,
    side: opts.doubleSided || opts.billboard ? DoubleSide : FrontSide,
  });
  if (opts.map) {
    material.map = opts.map;
    material.alphaTest = opts.alphaTest ?? 0.5;
  }
  if (opts.opacity !== undefined) {
    material.transparent = true;
    material.opacity = opts.opacity;
    material.depthWrite = false;
  }
  material.defines = defs;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, artUniforms, { uLod: lodUniform, uMapColor: mapColor, uMapMipBoost: mapMipBoost, uWindScale: windScale, uDepthPull: depthPull });
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('void main() {', `void main() {\n${FRAG_LOD_DISCARD}`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${MAP_HELPERS}`)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <lights_lambert_fragment>', '')
      .replace('#include <lights_fragment_begin>', FRAG_LIGHTS)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace('#include <opaque_fragment>', `${FRAG_SHADOW_TINT}\n#include <opaque_fragment>`)
      .replace('#include <fog_fragment>', FRAG_FOG);
  };
  material.customProgramCacheKey = () => key;

  const depthDefs = definesFor(opts, true);
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  if (opts.map) {
    // Leaf cards cast leaf-shaped shadows.
    depth.map = opts.map;
    depth.alphaTest = material.alphaTest;
  }
  depth.defines = depthDefs;
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, artUniforms, { uLod: lodUniform, uMapMipBoost: mapMipBoost, uWindScale: windScale });
    patchVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStWorld;\nvarying vec2 vStLod;\nuniform float uMapMipBoost;\n${DITHER_GLSL}`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${MAP_HELPERS}`)
      .replace('void main() {', `void main() {\n${FRAG_LOD_DISCARD}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n#ifdef USE_MAP\n  diffuseColor.a = stMipAlpha(diffuseColor.a, vMapUv);\n#endif');
  };
  depth.customProgramCacheKey = () => `depth:${key}`;

  return { material, depth, lod, mapColor, mapMipBoost, windScale, depthPull };
}
