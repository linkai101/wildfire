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
 *  - wildfire (`burn`): char, ash and scorch from the fire maps, embers in
 *    hot ground, fire light near flames, leaves and plants burned away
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
import { BURN_PARS, DITHER_GLSL, FOG_PARS, NOISE_GLSL, SKY_PARS } from './glsl';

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
  /**
   * How fire marks it (default `surface`):
   *  - `surface`: charred and ashed where it stands, per pixel (ground, buildings, rocks)
   *  - `wood`: bark, charred as a whole by the fire under the instance
   *  - `foliage`: leaves, browned, then dropped (some trees keep brown leaves)
   *  - `plant`: grass and small plants, browned, then burned away
   *  - `card`: far tree cards, darkened and thinned
   *  - `none`: untouched (glass, unlit)
   */
  burn?: BurnMode;
}

export type BurnMode = 'surface' | 'wood' | 'foliage' | 'plant' | 'card' | 'none';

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
#ifdef ST_BURN_INST
${BURN_PARS}
varying vec4 vStBurn;
varying float vStBurnSeed;
#endif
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
#ifdef ST_BURN_INST
{
  // Whole instances burn alike: sample the fire under the instance's origin.
  #ifdef USE_INSTANCING
    vec3 stBc = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #else
    vec3 stBc = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  #endif
  vStBurn = uFireOn > 0.5 ? stBurnAt(stBc.xz) : vec4(0.0);
  vStBurnSeed = fract(sin(dot(floor(stBc.xz * 4.0), vec2(12.9898, 78.233))) * 43758.5453);
}
#endif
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

/** Fire uniforms and helpers for the fragment shader (and the depth pass of leaves). */
const BURN_FRAG_PARS = /* glsl */ `
#ifndef ST_BURN_INST
${BURN_PARS}
#else
uniform float uFireOn;
uniform sampler2D uFireGlow;
uniform sampler2D uBurnFar;
uniform vec4 uBurnRect;
uniform vec4 uBurnFarRect;
float stFireLightAt(vec2 xz) {
  vec2 uv = (xz - uBurnRect.xy) * uBurnRect.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) return textureLod(uFireGlow, uv, 0.0).r;
  uv = (xz - uBurnFarRect.xy) * uBurnFarRect.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) return textureLod(uBurnFar, uv, 0.0).a;
  return 0.0;
}
varying vec4 vStBurn;
varying float vStBurnSeed;
#endif
${NOISE_GLSL}
uniform float uTime;
uniform vec3 uCharColor;
uniform vec3 uAshColor;
uniform vec3 uScorchColor;
uniform vec3 uLeafScorchColor;
uniform vec4 uBurnLook;
uniform vec4 uLeafBurn;
uniform vec3 uEmberColor;
uniform vec2 uEmber;
uniform vec3 uFireLightColor;
uniform float uFireLight;
`;

/**
 * Burn the surface colour (after vertex colour, before lighting): scorch,
 * then char with ash patches; leaves and plants drop away. Leaves
 * stEmber (emissive, added after the shadow tint) and stFireL (fire light).
 */
const FRAG_BURN = /* glsl */ `
vec3 stEmber = vec3(0.0);
float stFireL = 0.0;
#ifdef ST_BURN
if (uFireOn > 0.5) {
  #ifdef ST_BURN_INST
    vec4 stB = vStBurn;
  #else
    vec4 stB = stBurnAt(vStWorld.xz);
  #endif
  stFireL = stFireLightAt(vStWorld.xz);
  float stChar = stB.r;
  float stHeat = stB.g;
  vec3 stCol = diffuseColor.rgb;
  float stLum = dot(stCol, vec3(0.3333));
  float stFlick = 0.65 + 0.35 * sin(uTime * uEmber.y + stValueNoise(vStWorld.xz * 0.7) * 6.283);
  #if defined(ST_BURN_SURFACE)
    if (stChar > 0.002) {
      float stN = stValueNoise(vStWorld.xz * uBurnLook.w);
      float stN2 = stValueNoise(vStWorld.xz * 0.9 + 7.3);
      float stC = clamp(stChar * 1.3 - 0.3 * stN2, 0.0, 1.0);
      // Char with broad ash drifts, fine ash flecks and uneven blackness (painted, not noisy).
      float stF = stValueNoise(mat2(0.8, -0.6, 0.6, 0.8) * vStWorld.xz * uBurnLook.w * 8.0 + 3.1);
      vec3 stBurnt = uCharColor * (0.8 + 0.4 * stN2);
      stBurnt = mix(stBurnt, uAshColor, smoothstep(0.5, 0.8, stN) * uBurnLook.z);
      stBurnt = mix(stBurnt, uAshColor * 1.1, smoothstep(0.7, 0.9, stF) * uBurnLook.z * 0.7);
      stCol = mix(stCol, uScorchColor * (0.55 + stLum), smoothstep(0.0, 0.35, stC) * uBurnLook.y);
      stCol = mix(stCol, stBurnt, smoothstep(0.35, 0.85, stC) * uBurnLook.x);
    }
    if (stHeat > 0.002) {
      // Embers: small glowing flecks in the char, more of them the hotter it is.
      float stSpots = smoothstep(0.78 - 0.25 * stHeat, 0.95, stValueNoise(vStWorld.xz * 2.6 + vec2(0.0, uTime * 0.05)));
      stEmber = uEmberColor * uEmber.x * stHeat * stSpots * stFlick;
    }
  #elif defined(ST_BURN_WOOD)
    stCol = mix(stCol, uScorchColor * (0.4 + stLum), smoothstep(0.1, 0.4, stChar) * uBurnLook.y);
    stCol = mix(stCol, uCharColor * (0.8 + 0.6 * stValueNoise(vStWorld.xz * 3.0 + vStWorld.y * 2.0)), smoothstep(0.4, 0.9, stChar) * uBurnLook.x);
    if (stHeat > 0.002) {
      float stStreak = smoothstep(0.55, 0.9, stValueNoise(vec2(vStWorld.x + vStWorld.z, vStWorld.y * 1.5) * 2.2));
      stEmber = uEmberColor * uEmber.x * stHeat * stStreak * stFlick;
    }
  #elif defined(ST_BURN_FOLIAGE) || defined(ST_BURN_CARD)
    bool stKeep = vStBurnSeed < uLeafBurn.x;
    stCol = mix(stCol, uLeafScorchColor * (0.5 + stLum), smoothstep(0.1, 0.45, stChar));
    stCol = mix(stCol, uCharColor * 1.4, smoothstep(0.55, 1.0, stChar) * (stKeep ? 0.45 : 0.8));
    #ifdef ST_BURN_FOLIAGE
      if (!stKeep && stValueNoise(vStWorld.xz * 1.4 + vStWorld.y * 1.1) < smoothstep(uLeafBurn.y, uLeafBurn.z, stChar)) discard;
    #else
      if (!stKeep && stValueNoise(vStWorld.xz * 0.35 + vStWorld.y * 0.3) < 0.7 * smoothstep(uLeafBurn.y, uLeafBurn.z, stChar)) discard;
    #endif
    // Crowns alight: leaves glow with the flames.
    stEmber = uEmberColor * uEmber.x * 0.6 * smoothstep(0.3, 0.9, stHeat) * stFlick;
  #elif defined(ST_BURN_PLANT)
    stCol = mix(stCol, uLeafScorchColor * (0.5 + stLum), smoothstep(0.05, uLeafBurn.w, stChar));
    if (stChar > uLeafBurn.w + 0.15 * stValueNoise(vStWorld.xz * 2.0)) discard;
  #endif
  diffuseColor.rgb = stCol;
}
#endif
`;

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
#ifdef ST_BURN
${BURN_FRAG_PARS}
#endif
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
  // Fire light: flames light what is near them, from every side.
  #ifdef ST_BURN
  vec3 stFire = uFireLightColor * uFireLight * stFireL;
  #else
  vec3 stFire = vec3(0.0);
  #endif
  reflectedLight.directDiffuse += diffuseColor.rgb * stFire;
  stShade *= 1.0 - clamp(dot(stFire, vec3(0.3333)), 0.0, 1.0);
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

const FRAG_EMBER = /* glsl */ `
outgoingLight += stEmber;
`;

const DEPTH_BURN_PARS = /* glsl */ `
#if defined(ST_BURN_FOLIAGE) || defined(ST_BURN_PLANT)
uniform float uFireOn;
uniform vec4 uLeafBurn;
varying vec4 vStBurn;
varying float vStBurnSeed;
${NOISE_GLSL}
#endif
`;

/** Depth pass of leaves and plants: drop what fire burned away, so it casts no shadow. */
const DEPTH_BURN = /* glsl */ `
#if defined(ST_BURN_FOLIAGE) || defined(ST_BURN_PLANT)
if (uFireOn > 0.5) {
  float stChar = vStBurn.r;
  #ifdef ST_BURN_FOLIAGE
    if (vStBurnSeed >= uLeafBurn.x && stValueNoise(vStWorld.xz * 1.4 + vStWorld.y * 1.1) < smoothstep(uLeafBurn.y, uLeafBurn.z, stChar)) discard;
  #else
    if (stChar > uLeafBurn.w + 0.15 * stValueNoise(vStWorld.xz * 2.0)) discard;
  #endif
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
  const burn = o.unlit || o.opacity !== undefined ? 'none' : (o.burn ?? 'surface');
  if (burn !== 'none') {
    d.ST_BURN = '';
    d[`ST_BURN_${burn.toUpperCase()}`] = '';
    if (burn !== 'surface') d.ST_BURN_INST = '';
  }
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
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_BURN}`)
      .replace('#include <lights_lambert_fragment>', '')
      .replace('#include <lights_fragment_begin>', FRAG_LIGHTS)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace('#include <opaque_fragment>', `${FRAG_SHADOW_TINT}\n${FRAG_EMBER}\n#include <opaque_fragment>`)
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
      .replace('#include <common>', `#include <common>\nvarying vec3 vStWorld;\nvarying vec2 vStLod;\nuniform float uMapMipBoost;\n${DITHER_GLSL}\n${DEPTH_BURN_PARS}`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${MAP_HELPERS}`)
      .replace('void main() {', `void main() {\n${FRAG_LOD_DISCARD}\n${DEPTH_BURN}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\n#ifdef USE_MAP\n  diffuseColor.a = stMipAlpha(diffuseColor.a, vMapUv);\n#endif');
  };
  depth.customProgramCacheKey = () => `depth:${key}`;

  return { material, depth, lod, mapColor, mapMipBoost, windScale, depthPull };
}
