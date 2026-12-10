/**
 * The world index (the shared patches, paths and zones, and the areas, called
 * maps here, in order) and the world's site: where it is built in detail.
 * Both come from the world document, src/data/world.json (worldDoc.ts).
 * Everything is in one frame (metres, x east, z south).
 *
 * The game builds the whole world at once (worldDoc.worldLevel), detailed in
 * every area's square. The player walks anywhere inside the barrier, the
 * rectangle around every area's square, and starts at the start area's spawn.
 *
 * Pure: no Three.js.
 */
import type { Level, LevelPath, LevelZone, Patch, Rect, Vec2 } from './levelTypes';
import { playableRect } from './levelTypes';
import { playAreaOf } from './playArea';

export interface WorldMapEntry {
  id: string;
  name: string;
}

export interface WorldDef {
  version: 1;
  /** Maps in menu order; their terrain patches apply in this order, after the shared ones. */
  maps: WorldMapEntry[];
  /** The map the game opens on. */
  start: string;
  /** Ground shaping outside any one map (the hills between them). Applied first. */
  patches: Patch[];
  /** Roads that run through several maps or between them (the highway, the fire road link). */
  paths: LevelPath[];
  /** Woods between the maps (outside every zone, the biome's outer forest grows). */
  zones: LevelZone[];
}

/** One area as the game uses it: its square (built in detail) and play area. */
export interface SiteArea {
  id: string;
  name: string;
  square: Rect;
  playArea: Vec2[];
}

/**
 * Where the world is detailed: every area's square and play area, their
 * union, and the valley floor around them (the valley walls rise past it).
 */
export interface WorldSite {
  areas: SiteArea[];
  /** The union of the areas' squares. */
  span: Rect;
  /** The walkable world: invisible walls stand on its edge. The span, for now. */
  barrier: Rect;
  basin: Rect;
}

export function unionRect(rects: Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    minZ: Math.min(...rects.map((r) => r.minZ)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
}

/** The site of a world: one entry per area (from its Level), in world order. */
export function worldSite(world: Pick<WorldDef, 'maps'>, maps: Record<string, Pick<Level, 'terrain'>>, opts: { basinMargin: number }): WorldSite {
  const areas = world.maps.map((m) => {
    const l = maps[m.id];
    if (!l) throw new Error(`Map "${m.id}" is listed but not loaded`);
    return { id: m.id, name: m.name, square: playableRect(l), playArea: playAreaOf(l) };
  });
  const span = unionRect(areas.map((a) => a.square));
  const b = opts.basinMargin;
  return { areas, span, barrier: span, basin: { minX: span.minX - b, minZ: span.minZ - b, maxX: span.maxX + b, maxZ: span.maxZ + b } };
}

/** The site area `id`, or a thrown error naming the areas there are. */
export function siteArea(site: WorldSite, id: string): SiteArea {
  const a = site.areas.find((x) => x.id === id);
  if (!a) throw new Error(`No area "${id}" (areas: ${site.areas.map((x) => x.id).join(', ')})`);
  return a;
}

/** Problems with the world as a whole (each map is also checked by validateLevel). Never throws. */
export function validateWorld(world: unknown, maps: Record<string, Level>): string[] {
  const errors: string[] = [];
  if (typeof world !== 'object' || world === null) return ['world is not an object'];
  const w = world as Partial<WorldDef>;
  if (w.version !== 1) errors.push('world.version must be 1');
  if (!Array.isArray(w.maps) || w.maps.length === 0) return [...errors, 'world.maps must list at least one map'];
  for (const k of ['patches', 'paths', 'zones'] as const) if (!Array.isArray(w[k])) errors.push(`world.${k} must be an array`);
  if (errors.length) return errors;
  const ids = new Set<string>();
  for (const m of w.maps) {
    if (typeof m?.id !== 'string' || !/^[a-z0-9-]+$/.test(m.id)) errors.push(`world map id ${JSON.stringify(m?.id)} must be lower-case letters, digits and dashes`);
    else if (ids.has(m.id)) errors.push(`world map "${m.id}" is listed twice`);
    else if (!maps[m.id]) errors.push(`world map "${m.id}" has no file`);
    if (typeof m?.name !== 'string' || !m.name.trim()) errors.push(`world map ${JSON.stringify(m?.id)} needs a name`);
    ids.add(m.id);
  }
  if (typeof w.start !== 'string' || !ids.has(w.start)) errors.push('world.start must name a listed map');
  const listed = w.maps.filter((m) => maps[m.id]);
  const first = listed[0] ? maps[listed[0].id] : undefined;
  for (const m of listed) {
    const l = maps[m.id];
    if (first && l.terrain.seed !== first.terrain.seed) errors.push(`map "${m.id}": terrain.seed must match the other maps (${first.terrain.seed})`);
    if (first && l.biome !== first.biome) errors.push(`map "${m.id}": biome must match the other maps (${first.biome})`);
  }
  const lakes = listed.filter((m) => maps[m.id].terrain.lake);
  if (lakes.length > 1) errors.push(`only one map may hold a lake (${lakes.map((m) => m.id).join(', ')})`);
  const pathIds = new Set<string>();
  for (const p of [...w.paths!, ...listed.flatMap((m) => maps[m.id].paths)]) {
    if (pathIds.has(p.id)) errors.push(`path id "${p.id}" is used twice in the world`);
    pathIds.add(p.id);
  }
  return errors;
}
