/** The real world (src/data/world.json) split into the world index and one Level per area, for tests. */
import worldData from '../src/data/world.json';
import type { Level } from '../src/world/levelTypes';
import type { WorldDef } from '../src/world/worldDef';
import { splitWorld, type WorldDoc } from '../src/world/worldDoc';

export const worldDoc = worldData as unknown as WorldDoc;
const split = splitWorld(worldDoc);
export const world: WorldDef = split.world;
export const maps: Record<string, Level> = split.maps;
