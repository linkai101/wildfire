/**
 * Art preset shape and blending. Pure: no Three.js, so it is unit-tested.
 * Colours are sRGB hex strings and blend in linear light; numbers and number
 * arrays blend linearly; anything else snaps at the halfway point.
 */
import { lerpHex } from './color';

export type Vec3 = [number, number, number];

export interface ArtPreset {
  sun: { azimuth: number; elevation: number; color: string; intensity: number; discSize: number; discStrength: number };
  sky: {
    horizon: string;
    low: string;
    mid: string;
    top: string;
    /** Elevation (sin) where each stop takes over: horizon, low, mid, top. */
    stops: [number, number, number, number];
    glowColor: string;
    /** Tight glow exponent, tight strength, wide strength. */
    glowPower: number;
    glowStrength: number;
    glowWide: number;
    /** Colour the horizon drifts to on the side away from the sun. */
    away: string;
    awayAmount: number;
    cloudLit: string;
    cloudShade: string;
    cloudCover: number;
    cloudOpacity: number;
    cloudScale: number;
    stars: number;
  };
  light: {
    hemiSky: string;
    hemiGround: string;
    ambient: number;
    shadowTint: string;
    /** 0..1: how much sunlight a cast shadow removes (1 = full shadow). */
    shadowStrength: number;
    shadowTintAmount: number;
    /** Half-Lambert wrap: 0 = hard Lambert, 1 = fully wrapped. */
    wrap: number;
    rimStrength: number;
    rimPower: number;
  };
  fog: {
    density: number;
    heightDensity: number;
    heightFalloff: number;
    heightBase: number;
    hazeDesaturate: number;
    hazeLighten: number;
    hazeRate: number;
    max: number;
    /** How much of the sun glow leaks into fog. */
    glow: number;
  };
  ridges: { color: string; hazeNear: number; hazeFar: number; mist: number };
  post: {
    exposure: number;
    contrast: number;
    saturation: number;
    lift: Vec3;
    gamma: Vec3;
    gain: Vec3;
    highlightTint: string;
    highlightAmount: number;
    shadowTint: string;
    shadowAmount: number;
    bloomIntensity: number;
    bloomThreshold: number;
    vignette: number;
    grain: number;
  };
}

export type PresetMap = Record<string, ArtPreset>;

export function cloneDeep<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function lerpValue(a: unknown, b: unknown, t: number): unknown {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (typeof a === 'string' && typeof b === 'string') {
    if (a.startsWith('#') && b.startsWith('#')) return lerpHex(a, b, t);
    return t < 0.5 ? a : b;
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.map((v, i) => lerpValue(v, b[i], t));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out: Record<string, unknown> = {};
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    for (const k of Object.keys(ao)) out[k] = k in bo ? lerpValue(ao[k], bo[k], t) : ao[k];
    return out;
  }
  return t < 0.5 ? a : b;
}

/** Interpolate the sun azimuth along the short way round. */
function lerpAngle(a: number, b: number, t: number): number {
  let d = ((b - a) % 360 + 540) % 360 - 180;
  return a + d * t;
}

export function lerpPreset(a: ArtPreset, b: ArtPreset, t: number): ArtPreset {
  const k = Math.min(1, Math.max(0, t));
  const out = lerpValue(a, b, k) as ArtPreset;
  out.sun.azimuth = lerpAngle(a.sun.azimuth, b.sun.azimuth, k);
  return out;
}

/** Smooth ease for preset blends. */
export const easeInOut = (t: number) => t * t * (3 - 2 * t);

/** Copy every leaf of src into dst in place (keeps object identity for UI bindings). */
export function assignDeep(dst: Record<string, unknown>, src: Record<string, unknown>): void {
  for (const k of Object.keys(src)) {
    const s = src[k];
    const d = dst[k];
    if (Array.isArray(s) && Array.isArray(d)) {
      for (let i = 0; i < s.length; i++) d[i] = s[i];
    } else if (s && typeof s === 'object' && d && typeof d === 'object') {
      assignDeep(d as Record<string, unknown>, s as Record<string, unknown>);
    } else {
      dst[k] = s;
    }
  }
}

/** Sun direction (pointing toward the sun) from azimuth/elevation in degrees. */
export function sunDirection(azimuthDeg: number, elevationDeg: number): Vec3 {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
}
