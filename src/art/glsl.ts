/**
 * GLSL shared by every stylised shader. The sky gradient is the single source
 * for both the sky dome and the fog colour, so distant geometry dissolves into
 * exactly the sky behind it.
 */

export const SKY_PARS = /* glsl */ `
uniform vec3 uSkyHorizon;
uniform vec3 uSkyLow;
uniform vec3 uSkyMid;
uniform vec3 uSkyTop;
uniform vec4 uSkyStops;
uniform vec3 uSkyAway;
uniform float uSkyAwayAmt;
uniform vec3 uSunDir;
uniform vec3 uSunGlowColor;
uniform vec3 uSunGlow;
uniform vec4 uSmokeHaze;
uniform vec2 uSmokeFx;

vec3 skyGradient(vec3 dir, float glowScale) {
  float y = dir.y;
  vec3 c = uSkyHorizon;
  c = mix(c, uSkyLow, smoothstep(uSkyStops.x, uSkyStops.y, y));
  c = mix(c, uSkyMid, smoothstep(uSkyStops.y, uSkyStops.z, y));
  c = mix(c, uSkyTop, smoothstep(uSkyStops.z, uSkyStops.w, y));
  // The side of the sky away from the sun drifts cooler near the horizon.
  vec2 dh = normalize(dir.xz + vec2(1e-5));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-5));
  float away = (0.5 - 0.5 * dot(dh, sh)) * (1.0 - smoothstep(-0.05, 0.45, y));
  c = mix(c, uSkyAway, away * uSkyAwayAmt);
  // Sun glow: a tight halo and a broad warm wash.
  float s = max(dot(dir, uSunDir), 0.0);
  c += uSunGlowColor * (pow(s, uSunGlow.x) * uSunGlow.y + s * s * s * uSunGlow.z) * glowScale * (1.0 - uSmokeHaze.a * uSmokeFx.y);
  // Wildfire smoke: the sky takes the smoke's hue at its own brightness, most near the horizon.
  if (uSmokeHaze.a > 0.0) {
    float hz = uSmokeHaze.a * (1.0 - 0.6 * smoothstep(0.0, 0.8, y));
    vec3 hue = uSmokeHaze.rgb / max(dot(uSmokeHaze.rgb, vec3(0.3333)), 1e-3);
    c = mix(c, hue * dot(c, vec3(0.3333)), hz);
  }
  return c;
}
`;

export const FOG_PARS = /* glsl */ `
uniform float uFogDensity;
uniform vec3 uFogHeight;
uniform vec3 uHaze;
uniform float uFogMax;
uniform float uFogGlow;
uniform vec2 uHorizonFade;

// Colour fog: exp² distance falloff toward the sky colour along the view ray,
// valley height fog, and a haze that desaturates and lightens far geometry.
vec3 applyStylisedFog(vec3 col, vec3 worldPos, vec3 camPos) {
  vec3 toFrag = worldPos - camPos;
  float d = length(toFrag);
  vec3 dir = toFrag / max(d, 1e-4);
  vec3 sky = skyGradient(dir, uFogGlow);

  float hazeT = 1.0 - exp(-d * uHaze.z);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(l), hazeT * uHaze.x);
  col = mix(col, sky, hazeT * uHaze.y);

  float fd = d * uFogDensity * (1.0 + uSmokeHaze.a * uSmokeFx.x);
  float fog = 1.0 - exp(-fd * fd);
  float hAbove = max(worldPos.y - uFogHeight.z, 0.0);
  float hf = uFogHeight.x * exp(-hAbove * uFogHeight.y) * (1.0 - exp(-d * 0.012));
  fog = clamp(fog + hf, 0.0, uFogMax);
  // Render distance: the far landscape dissolves completely into the sky
  // before it ends, so its edge never shows against the backdrop ridges.
  float edge = smoothstep(uHorizonFade.x, uHorizonFade.y, length(toFrag.xz));
  return mix(col, sky, max(fog, edge));
}
`;

export const NOISE_GLSL = /* glsl */ `
float stHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float stValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = stHash12(i);
  float b = stHash12(i + vec2(1.0, 0.0));
  float c = stHash12(i + vec2(0.0, 1.0));
  float d = stHash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float stFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * stValueNoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    a *= 0.5;
  }
  return s;
}
`;

export const DITHER_GLSL = /* glsl */ `
float stBayer4(vec2 fc) {
  ivec2 p = ivec2(mod(fc, 4.0));
  int i = p.x + p.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i]) + 0.5) / 16.0;
}
`;

/**
 * Wildfire maps (src/fire/FireRenderer.ts): char (r), heat (g) and steam (b)
 * at a world x/z, from the fine grid over the loaded map, else the coarse
 * one over the world; and the fire light there.
 */
export const BURN_PARS = /* glsl */ `
uniform float uFireOn;
uniform sampler2D uBurnMap;
uniform vec4 uBurnRect;
uniform sampler2D uBurnFar;
uniform vec4 uBurnFarRect;
uniform sampler2D uFireGlow;
vec4 stBurnAt(vec2 xz) {
  vec2 uv = (xz - uBurnRect.xy) * uBurnRect.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) return textureLod(uBurnMap, uv, 0.0);
  uv = (xz - uBurnFarRect.xy) * uBurnFarRect.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) return textureLod(uBurnFar, uv, 0.0);
  return vec4(0.0);
}
float stFireLightAt(vec2 xz) {
  vec2 uv = (xz - uBurnRect.xy) * uBurnRect.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) return textureLod(uFireGlow, uv, 0.0).r;
  uv = (xz - uBurnFarRect.xy) * uBurnFarRect.zw;
  if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) return textureLod(uBurnFar, uv, 0.0).a;
  return 0.0;
}
`;
