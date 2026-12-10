/**
 * The world's data: src/data/world.json, the whole world in one document
 * (src/world/worldDoc.ts). Validated at load; the game refuses to start on
 * errors. Loading gives the world index, the site (where the world is
 * detailed) and the whole world as one level (what the game builds).
 */
import worldData from '../data/world.json';
import { config } from '../config';
import { worldSite, type WorldDef, type WorldSite } from './worldDef';
import { splitWorld, validateWorldDoc, worldLevel, type WorldDoc, type WorldLevel } from './worldDoc';

export interface LoadedWorld {
  world: WorldDef;
  site: WorldSite;
  /** The whole world as one level. */
  level: WorldLevel;
}

export function loadWorld(): LoadedWorld {
  const errors = validateWorldDoc(worldData);
  if (errors.length) throw new Error(`world.json is invalid:\n  ${errors.join('\n  ')}`);
  const doc = worldData as unknown as WorldDoc;
  const { world, maps } = splitWorld(doc);
  const site = worldSite(world, maps, { basinMargin: config.height.basinMargin });
  return { world, site, level: worldLevel(doc, site.span) };
}
