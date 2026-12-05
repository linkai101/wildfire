/**
 * Procedural faceted rocks for PropRegistry's rock and boulder props.
 * Origin at the base centre, Y up, metres. Colours from the biome palette.
 */
import type { BufferGeometry } from 'three';
import type { LinearPalette } from '../fields';
import { mulberry32 } from '../noise';
import { GeoBuilder, lump, mixRgb, trs } from './geomKit';

export const ROCK_VARIANT_COUNT = 3;

/** Faceted rock: warm lit top, cool violet underside. */
export function buildRock(pal: LinearPalette, variant: number, size = 1): BufferGeometry {
  const rand = mulberry32(9000 + variant);
  const b = new GeoBuilder();
  const g = lump(1, 1, 0.28, 300 + variant);
  b.add(g, {
    flat: true,
    matrix: trs(0, 0.25, 0, rand() * 6, size * (1.2 + rand() * 0.5), size * (0.7 + rand() * 0.3), size * (1 + rand() * 0.3)),
    color: (_p, n) => mixRgb(pal.rockShade, pal.rockLit, Math.min(1, Math.max(0, n.y * 0.8 + 0.45))),
  });
  // A smaller companion stone for a less lonely silhouette.
  if (variant % 2 === 0) {
    const g2 = lump(0.55, 0, 0.25, 400 + variant);
    b.add(g2, {
      flat: true,
      matrix: trs(size * 1.3, 0.1, size * 0.4, rand() * 6, size, size * 0.7, size),
      color: (_p, n) => mixRgb(pal.rockShade, pal.rockLit, Math.min(1, Math.max(0, n.y * 0.8 + 0.45))),
    });
    g2.dispose();
  }
  g.dispose();
  return b.build();
}
