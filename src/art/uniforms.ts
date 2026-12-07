/**
 * Uniforms shared by every stylised shader (materials, sky, water, ridges).
 * The same uniform objects are handed to every program, so the ArtDirector
 * writes a preset once and the whole world follows.
 */
import { Color, Vector2, Vector3, Vector4 } from 'three';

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
};

export type ArtUniforms = typeof artUniforms;
