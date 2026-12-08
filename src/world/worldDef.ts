/**
 * The world: src/data/world.json plus one level per map in
 * src/data/maps/<id>.json, all in one frame (metres, x east, z south).
 *
 * Maps are played and edited one at a time, each in its own square. The
 * ground, though, is one landscape: the hills, roads and woods shared in
 * world.json, then every map's patches, paths, zones and lake in world order.
 * So the active map's distant view (its outer landscape) is the real rest of
 * the world: the town seen from the lookout is where the town map is, and the
 * other maps' buildings stand there as cheap scenery (worldCompose below).
 *
 * Pure: no Three.js.
 */
import type { LakeDef, Level, LevelPath, LevelProp, LevelZone, Patch, Rect } from './levelTypes';
import { playableRect } from './levelTypes';
import { playAreaOf, pointInPolygon } from './playArea';
import { DETAIL_KINDS, townModels } from './town/townManifest';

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

/** What the active map takes from the rest of the world. */
export interface WorldContext {
  /** Valley floor around every map: the valley walls rise beyond it. */
  basin: Rect;
  /** Patches that come before and after the active map's (world order). */
  patchesBefore: Patch[];
  patchesAfter: Patch[];
  /** The shared paths and the other maps' paths. */
  paths: LevelPath[];
  /** The shared zones and the other maps' zones (the active map's are listed after these, so they win). */
  zones: LevelZone[];
  /** The world's lake, when another map holds it. */
  lake?: LakeDef;
  /** The other maps' props outside the active map, drawn as distant scenery (only what shows from afar: see isScenery). */
  props: LevelProp[];
  /** Circles the other maps keep clear of trees (dressing areas with clearVegetation). */
  clearings: { x: number; z: number; r: number }[];
}

export function unionRect(rects: Rect[]): Rect {
  return {
    minX: Math.min(...rects.map((r) => r.minX)),
    minZ: Math.min(...rects.map((r) => r.minZ)),
    maxX: Math.max(...rects.map((r) => r.maxX)),
    maxZ: Math.max(...rects.map((r) => r.maxZ)),
  };
}

/** The context for `activeId`. `maps` holds every map's level by id (the active one may be a live, edited copy). */
export function composeWorld(world: WorldDef, maps: Record<string, Level>, activeId: string, opts: { basinMargin: number }): WorldContext {
  const idx = world.maps.findIndex((m) => m.id === activeId);
  if (idx < 0) throw new Error(`world.json has no map "${activeId}"`);
  const levelOf = (id: string) => {
    const l = maps[id];
    if (!l) throw new Error(`Map "${id}" is listed in world.json but not loaded`);
    return l;
  };
  const entries = world.maps.map((m) => ({ ...m, level: levelOf(m.id), rect: playableRect(levelOf(m.id)) }));
  const others = entries.filter((_, i) => i !== idx);
  const activeArea = playAreaOf(entries[idx].level);
  const all = unionRect(entries.map((e) => e.rect));
  const m = opts.basinMargin;

  const clearings: WorldContext['clearings'] = [];
  for (const e of others)
    for (const a of e.level.dressing?.areas ?? []) if (a.clearVegetation) clearings.push({ x: a.center[0], z: a.center[1], r: a.radius });

  return {
    basin: { minX: all.minX - m, minZ: all.minZ - m, maxX: all.maxX + m, maxZ: all.maxZ + m },
    patchesBefore: [...world.patches, ...entries.slice(0, idx).flatMap((e) => e.level.terrain.patches)],
    patchesAfter: entries.slice(idx + 1).flatMap((e) => e.level.terrain.patches),
    paths: [...world.paths, ...others.flatMap((e) => e.level.paths)],
    zones: [...world.zones, ...others.flatMap((e) => e.level.zones)],
    lake: others.find((e) => e.level.terrain.lake)?.level.terrain.lake,
    // Not inside the active map's play area, where they would stand without colliders.
    props: others.flatMap((e) => e.level.props.filter((p) => isScenery(p) && !pointInPolygon(p.position[0], p.position[2], activeArea))),
    clearings,
  };
}

/**
 * Whether another map draws this prop in its distant scenery: buildings and
 * landmarks do; kit models (trees and dressing come from the shared zones),
 * interiors (`params.interior`), small details (cars, street furniture, signs,
 * fixtures: townManifest's DETAIL_KINDS) and props marked `params.detail` do
 * not. From afar a map is its buildings and its roads.
 */
export function isScenery(p: LevelProp): boolean {
  if (p.type === 'kit' || p.params?.interior || p.params?.detail) return false;
  const kind = p.type === 'model' ? townModels[String(p.params?.model)]?.kind : undefined;
  return !kind || !DETAIL_KINDS.has(kind);
}

/** The level's ground with the rest of the world's: what the HeightSampler reads. */
export function mergeGround(level: Level, ctx: WorldContext | null): Pick<Level, 'terrain' | 'paths'> {
  if (!ctx) return level;
  return {
    terrain: { ...level.terrain, patches: [...ctx.patchesBefore, ...level.terrain.patches, ...ctx.patchesAfter], lake: level.terrain.lake ?? ctx.lake },
    paths: [...ctx.paths, ...level.paths],
  };
}

/** The zones the forest reads: the world's first, so the active map's win where they overlap. */
export function mergeZones(level: Level, ctx: WorldContext | null): LevelZone[] {
  return ctx ? [...ctx.zones, ...level.zones] : level.zones;
}

/** `href` with `?map=` set to `id`, its other query parameters kept. */
export function mapUrl(href: string, id: string): string {
  const u = new URL(href);
  u.searchParams.set('map', id);
  return u.toString();
}

/** A map picked in game (remembered for the tab): the map, and the page's ?map= when it was picked. */
export interface MapPick {
  map: string;
  from: string | null;
}

/**
 * The map to open: the in-game pick while the page's ?map= is still the one
 * it was picked over (so a reload stays on it), else ?map= (null: the start map).
 */
export function requestedMap(urlMap: string | null, pick: MapPick | null): string | null {
  return pick && pick.from === urlMap ? pick.map : urlMap;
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
