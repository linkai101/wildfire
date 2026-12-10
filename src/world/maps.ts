/**
 * The world's data: src/data/world.json and every map in src/data/maps/ (one
 * level file per map, named by its id). Validated at load; the game refuses
 * to start on errors.
 */
import worldData from '../data/world.json';
import { config } from '../config';
import type { Level } from './levelTypes';
import { assertLevel } from './levelValidate';
import { composeWorld, validateWorld, type WorldContext, type WorldDef } from './worldDef';

const files = import.meta.glob('../data/maps/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

export interface LoadedWorld {
  world: WorldDef;
  maps: Record<string, Level>;
}

/** Map id from a file path: src/data/maps/<id>.json. */
const idOf = (path: string) => path.split('/').pop()!.replace(/\.json$/, '');

export function loadWorld(): LoadedWorld {
  const maps: Record<string, Level> = {};
  for (const [path, data] of Object.entries(files)) maps[idOf(path)] = assertLevel(data, `maps/${idOf(path)}.json`);
  const errors = validateWorld(worldData, maps);
  if (errors.length) throw new Error(`world.json is invalid:\n  ${errors.join('\n  ')}`);
  return { world: worldData as unknown as WorldDef, maps };
}

/** The map to open: `requested` if the world has it, else the world's start map. */
export function resolveMapId(w: LoadedWorld, requested: string | null): string {
  if (requested && w.world.maps.some((m) => m.id === requested)) return requested;
  if (requested) console.warn(`No map "${requested}"; opening "${w.world.start}"`);
  return w.world.start;
}

/** The rest of the world around map `id` (with `live` standing in for that map's saved file). */
export function contextFor(w: LoadedWorld, id: string, live?: Level): WorldContext {
  return composeWorld(w.world, live ? { ...w.maps, [id]: live } : w.maps, id, { basinMargin: config.height.basinMargin });
}
