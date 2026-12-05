/** Pure colour helpers (no Three.js). Hex strings are sRGB; RGB tuples are linear 0..1. */
export type RGB = [number, number, number];

export function hexToSrgb(hex: string): RGB {
  const h = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Bad colour "${hex}"`);
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function srgbToHex(c: RGB): string {
  const to = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(c[0])}${to(c[1])}${to(c[2])}`.toUpperCase();
}

export const srgbChannelToLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
export const linearChannelToSrgb = (c: number) =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

export function hexToLinear(hex: string): RGB {
  const s = hexToSrgb(hex);
  return [srgbChannelToLinear(s[0]), srgbChannelToLinear(s[1]), srgbChannelToLinear(s[2])];
}

export function linearToHex(c: RGB): string {
  return srgbToHex([linearChannelToSrgb(c[0]), linearChannelToSrgb(c[1]), linearChannelToSrgb(c[2])]);
}

/** Blend two hex colours in linear light. */
export function lerpHex(a: string, b: string, t: number): string {
  const x = hexToLinear(a);
  const y = hexToLinear(b);
  return linearToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

export function lerpRgb(a: RGB, b: RGB, t: number, out: RGB = [0, 0, 0]): RGB {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}
