/**
 * Uniforms shared by every stylised shader (materials, sky, water, ridges).
 * The same uniform objects are handed to every program, so the ArtDirector
 * writes a preset once and the whole world follows.
 */
import { Color, DataTexture, LinearFilter, Vector2, Vector3, Vector4, type Texture } from 'three';

/** A 1×1 all-zero texture: no fire until the fire system binds real maps. */
function emptyMap(): Texture {
  const t = new DataTexture(new Uint8Array(4), 1, 1);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** How many local lights the stylised material takes. */
export const LOCAL_LIGHTS = 4;

export const artUniforms = {
  uTime: { value: 0 },
  uCamPos: { value: new Vector3() },

  // Sky gradient (also the fog colour source).
  uSkyHorizon: { value: new Color() },
  uSkyLow: { value: new Color() },
  uSkyMid: { value: new Color() },
  uSkyTop: { value: new Color() },
  uSkyStops: { value: new Vector4() },
  uSkyAway: { value: new Color() },
  uSkyAwayAmt: { value: 0 },
  uSunDir: { value: new Vector3(0, 1, 0) },
  uSunColor: { value: new Color() },
  uSunGlowColor: { value: new Color() },
  /** x: tight power, y: tight strength, z: wide strength */
  uSunGlow: { value: new Vector3() },
  /** x: disc cos-size, y: disc strength */
  uSunDisc: { value: new Vector2() },
  uCloudLit: { value: new Color() },
  uCloudShade: { value: new Color() },
  /** x: cover, y: opacity, z: scale */
  uCloud: { value: new Vector3() },
  uStars: { value: 0 },

  // Lighting.
  uHemiSky: { value: new Color() },
  uHemiGround: { value: new Color() },
  uAmbient: { value: 0.5 },
  /** The sun's (or moon's) light intensity, as on the directional light. */
  uSunLight: { value: 1 },
  uShadowTint: { value: new Color() },
  uShadowTintAmt: { value: 0.8 },
  /**
   * Local lights (a desk lamp...), lighting every stylised surface near them:
   * xyz world position and w reach (m; 0 = off), and colour times strength.
   * World sets them from the level's props; LOCAL_LIGHTS slots.
   */
  uLocalPos: { value: Array.from({ length: LOCAL_LIGHTS }, () => new Vector4()) },
  uLocalColor: { value: Array.from({ length: LOCAL_LIGHTS }, () => new Vector3()) },
  uWrap: { value: 0.4 },
  /** x: strength, y: power */
  uRim: { value: new Vector2() },

  // Fog.
  uFogDensity: { value: 0.001 },
  /** x: density, y: falloff, z: base height */
  uFogHeight: { value: new Vector3() },
  /** x: desaturate, y: lighten, z: rate */
  uHaze: { value: new Vector3() },
  uFogMax: { value: 0.97 },
  uFogGlow: { value: 0.8 },
  /** Horizontal distance over which the world dissolves fully into the sky (render distance): x start, y end. */
  uHorizonFade: { value: new Vector2(1000, 2000) },

  // Ridgelines: colour, haze near/far layer, valley mist.
  uRidgeColor: { value: new Color() },
  uRidgeHaze: { value: new Vector2() },
  uRidgeMist: { value: 0.4 },

  // Wind: x strength, y speed, z gust.
  uWind: { value: new Vector3() },
  /** Far-normal flattening: x start, y end, z amount */
  uFlatten: { value: new Vector3() },

  // Wildfire (src/fire/FireRenderer.ts writes these; see config.fire.look).
  /** 1 while any fire or scar exists (shaders skip all fire work at 0). */
  uFireOn: { value: 0 },
  /** Fine fire grid over the loaded map: r char, g heat, b steam. Rect: minX, minZ, 1/width, 1/depth. */
  uBurnMap: { value: emptyMap() },
  uBurnRect: { value: new Vector4(0, 0, 0, 0) },
  /** Coarse fire grid over the world, same channels. */
  uBurnFar: { value: emptyMap() },
  uBurnFarRect: { value: new Vector4(0, 0, 0, 0) },
  /** Fire light: blurred heat over the fine grid's rect. */
  uFireGlow: { value: emptyMap() },
  uCharColor: { value: new Color() },
  uAshColor: { value: new Color() },
  uScorchColor: { value: new Color() },
  uLeafScorchColor: { value: new Color() },
  /** x char amount, y scorch amount, z ash, w ash noise scale */
  uBurnLook: { value: new Vector4() },
  /** x leaf keep fraction, y leaf drop start, z leaf drop end, w plant burn-away */
  uLeafBurn: { value: new Vector4() },
  uEmberColor: { value: new Color() },
  /** x ember strength, y flicker speed */
  uEmber: { value: new Vector2() },
  uFireLightColor: { value: new Color() },
  uFireLight: { value: 0 },
  /** Smoke haze over sky and fog: rgb hue, a amount. */
  uSmokeHaze: { value: new Vector4(0, 0, 0, 0) },
  /** x fog density boost at full haze, y sun glow dimming */
  uSmokeFx: { value: new Vector2() },
};

export type ArtUniforms = typeof artUniforms;
