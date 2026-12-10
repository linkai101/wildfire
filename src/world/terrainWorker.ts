/**
 * The terrain worker: builds near-LOD terrain chunks off the main thread, so
 * walking (or flying) into new ground never stalls a frame. It keeps its own
 * HeightSampler and WorldFields (pure modules), made from the same level,
 * site, biome and config as the main thread's (`init`), and answers each
 * `build` with the chunk's arrays, recentred on the chunk, transferred.
 *
 * Messages are tagged with a generation: after a rebuild (a new `init`) the
 * main thread drops answers from the old one.
 */
import { biomes, type BiomeName } from '../art/palette';
import { config } from '../config';
import { WorldFields } from './fields';
import { HeightSampler } from './HeightSampler';
import type { Rect, Vec2 } from './levelTypes';
import { terrainGridArrays, type GridArrays } from './terrainGrid';
import type { WorldLevel } from './worldDoc';

/** The config sections the terrain reads (the main thread's, tuning included). */
export type TerrainConfig = Pick<typeof config, 'height' | 'world' | 'habitat' | 'vegetation'>;

export type TerrainRequest =
  | { kind: 'init'; gen: number; level: WorldLevel; squares: Rect[]; playAreas: Vec2[][]; walkable: Rect; basin: Rect; biome: BiomeName; config: TerrainConfig }
  | { kind: 'build'; gen: number; key: string; x0: number; z0: number };

export interface TerrainResult {
  gen: number;
  key: string;
  arrays: GridArrays;
}

let gen = -1;
let fields: WorldFields | null = null;

self.onmessage = (e: MessageEvent<TerrainRequest>) => {
  const m = e.data;
  if (m.kind === 'init') {
    Object.assign(config.height, m.config.height);
    Object.assign(config.world, m.config.world);
    Object.assign(config.habitat, m.config.habitat);
    Object.assign(config.vegetation, m.config.vegetation);
    gen = m.gen;
    const sampler = new HeightSampler(m.level, config.height, m.basin);
    fields = new WorldFields(sampler, m.level.zones, biomes[m.biome], config.vegetation, { squares: m.squares, playAreas: m.playAreas, walkable: m.walkable }, m.level.terrain.seed);
    return;
  }
  if (m.gen !== gen || !fields) return;
  const w = config.world;
  const cells = Math.round(w.chunkSize / w.nearRes);
  const a = terrainGridArrays(fields, { x0: m.x0, z0: m.z0, cellsX: cells, cellsZ: cells, res: w.nearRes, skirt: w.skirtDepth });
  // Recentre on the chunk (as Terrain does), so LOD distances are measured from its centre.
  const cx = m.x0 + w.chunkSize / 2;
  const cz = m.z0 + w.chunkSize / 2;
  for (let i = 0; i < a.pos.length; i += 3) {
    a.pos[i] -= cx;
    a.pos[i + 2] -= cz;
  }
  const result: TerrainResult = { gen: m.gen, key: m.key, arrays: a };
  (self as unknown as Worker).postMessage(result, [a.pos.buffer, a.nor.buffer, a.col.buffer, a.index.buffer]);
};
