/**
 * What the lake's drop has left high and dry: a dock built out over water
 * that is now mud, and a staff gauge whose marks climb far above the ground,
 * stained up to where the water used to stand. Origins at the base, Y up,
 * metres; built from boxes in config.buildings.lakeside's weathered colours.
 */
import type { BufferGeometry } from 'three';
import { config } from '../../config';
import { hexToLinear } from '../../art/color';
import { mulberry32 } from '../noise';
import { GeoBuilder, box, mixRgb, trs } from './geomKit';

/** The dock's size from its params: length out along +Z, width, deck height over the origin, how far the piles reach under it. */
export function dockSize(p: Record<string, unknown>) {
  const d = config.buildings.lakeside.dock;
  return { length: Number(p.length ?? d.length), width: Number(p.width ?? d.width), deck: Number(p.deck ?? d.deck), pileDepth: Number(p.pileDepth ?? d.pileDepth) };
}

/** A plank dock from the old shore (origin) out along +Z on pairs of piles; a few boards gone, the rest greyed. */
export function buildDock(params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings.lakeside;
  const { length, width, deck, pileDepth } = dockSize(params);
  const wood = hexToLinear(c.wood), dark = hexToLinear(c.woodDark), stain = hexToLinear(c.stain);
  const rand = mulberry32(Number(params.seed ?? 7));
  const b = new GeoBuilder();
  const d = c.dock;
  // Planks across, each a little different; now and then one is missing.
  for (let z = d.plank / 2; z < length; z += d.plank + d.gap) {
    if (z > 1 && rand() < d.missing) continue;
    const col = mixRgb(wood, dark, rand() * 0.45);
    b.add(box(width + (rand() - 0.5) * 0.08, d.thick, d.plank), { flat: true, color: col, matrix: trs((rand() - 0.5) * 0.05, deck - d.thick / 2, z, (rand() - 0.5) * 0.03) });
  }
  // Two stringers under the planks.
  for (const x of [-width / 2 + 0.15, width / 2 - 0.15]) b.add(box(0.12, 0.18, length), { flat: true, color: dark, matrix: trs(x, deck - d.thick - 0.09, length / 2) });
  // Piles in pairs; the old waterline's stain runs along them at the height the water reached (the deck's base).
  for (let z = 0.3; z <= length; z += d.pileSpacing) {
    for (const x of [-width / 2 + 0.12, width / 2 - 0.12]) {
      const top = deck - d.thick, bottom = -pileDepth;
      const line = top - d.stainBelowDeck;
      b.add(box(d.pile, top - line, d.pile), { flat: true, color: dark, matrix: trs(x, (top + line) / 2, z) });
      b.add(box(d.pile, line - bottom, d.pile), { flat: true, color: mixRgb(dark, stain, 0.7), matrix: trs(x, (line + bottom) / 2, z) });
    }
  }
  return b.build();
}

/** The gauge's size: post height over its base, and the height (over the base) the water's stain reaches. */
export function gaugeSize(p: Record<string, unknown>) {
  const g = config.buildings.lakeside.gauge;
  return { height: Number(p.height ?? g.height), stain: Number(p.stain ?? g.stain) };
}

/**
 * A staff gauge: a white board on a post, ticked every `tick` m, a long tick each half metre and a red block each
 * metre. Below `stain` the board is stained the colour of the old water; above it, clean.
 */
export function buildLakeGauge(params: Record<string, unknown>): BufferGeometry {
  const c = config.buildings.lakeside;
  const g = c.gauge;
  const { height, stain } = gaugeSize(params);
  const post = hexToLinear(c.woodDark), board = hexToLinear(g.board), ink = hexToLinear(g.ink), red = hexToLinear(g.red);
  const stained = (col: ReturnType<typeof hexToLinear>, y: number) => (y < stain ? mixRgb(col, hexToLinear(c.stain), g.stainAmount) : col);
  const b = new GeoBuilder();
  b.add(box(g.post, height, g.post), { flat: true, color: post, matrix: trs(0, height / 2, 0) });
  const face = g.post / 2 + g.boardThick / 2;
  const top = height - 0.1;
  // The board in two parts, stained below the old water's line.
  const lo = Math.min(Math.max(g.from, stain), top);
  if (lo > g.from) b.add(box(g.boardWidth, lo - g.from, g.boardThick), { flat: true, color: stained(board, g.from), matrix: trs(0, (g.from + lo) / 2, face) });
  if (top > lo) b.add(box(g.boardWidth, top - lo, g.boardThick), { flat: true, color: board, matrix: trs(0, (lo + top) / 2, face) });
  const n = Math.floor((top - g.from) / g.tick);
  for (let i = 0; i <= n; i++) {
    const y = g.from + i * g.tick;
    const cm = Math.round(y * 100);
    const metre = cm % 100 === 0;
    const half = !metre && cm % 50 === 0;
    const w = metre ? g.boardWidth * 0.9 : half ? g.boardWidth * 0.6 : g.boardWidth * 0.3;
    const col = stained(metre ? red : ink, y);
    b.add(box(w, g.tickHeight, 0.01), { flat: true, color: col, matrix: trs(-g.boardWidth / 2 + w / 2 + 0.01, y, face + g.boardThick / 2 + 0.005) });
  }
  return b.build();
}
