/**
 * The world document: src/data/world.json, the whole world in one file.
 *
 * Areas are the places you play (the maps in the menu): each has a name, a
 * square built in detail and a play area. Everything else is in one list per
 * kind (patches, paths, zones, props, dressing, markers, triggers), in one
 * frame (metres, x east, z south). An entity tagged with `area` belongs to
 * that area; an untagged patch, path or zone is shared by the whole world.
 * Lists are kept in world order: the shared entities first, then each area's
 * in area order (the order the ground is shaped in).
 *
 * The game builds the whole world from `worldLevel`: one Level holding every
 * entity (tags kept). `splitWorld` gives each area as its own Level (what the
 * validator and the site read), and `joinWorld` is its exact inverse, which
 * scripts/build-world.ts uses to write the document (tested on the real world).
 *
 * Pure: no Three.js.
 */
import type { DressingArea, LakeDef, Level, LevelMarker, LevelPath, LevelProp, LevelTrigger, LevelZone, PathDressing, Patch, Rect, Vec2 } from './levelTypes';
import { validateLevel } from './levelValidate';
import { validateWorld, type WorldDef } from './worldDef';

export interface WorldArea {
  /** Lower-case letters, digits and dashes (entities tag it; screenshot views group by it). */
  id: string;
  /** Shown in the menu. */
  name: string;
  /** The square built in detail: `size` metres, centred on `center` (default [0, 0]). */
  size: number;
  center?: Vec2;
  /** The ground the player may walk, inside the square (default: the whole square). */
  playArea?: Vec2[];
}

/** An entity of the world document: `area` names the area it belongs to (none: shared). */
export type Tagged<T> = T & { area?: string };

export interface WorldDoc {
  version: 2;
  /** The area the game opens on. */
  start: string;
  biome: Level['biome'];
  seed: number;
  defaultArtPreset: string;
  /** In menu order, which is also the order their ground is shaped in. */
  areas: WorldArea[];
  /** The world's one lake, held by an area. */
  lake?: LakeDef & { area: string };
  patches: Tagged<Patch>[];
  paths: Tagged<LevelPath>[];
  zones: Tagged<LevelZone>[];
  props: Tagged<LevelProp>[];
  dressing: { areas: Tagged<DressingArea>[]; paths: Tagged<PathDressing>[] };
  markers: Tagged<LevelMarker>[];
  triggers: Tagged<LevelTrigger>[];
}

/** The per-area view: the world index and one Level per area. */
export interface SplitWorld {
  world: WorldDef;
  maps: Record<string, Level>;
}

function untag<T>(e: Tagged<T>): T {
  const { area: _area, ...rest } = e as T & { area?: string };
  return rest as T;
}
const shared = <T>(list: Tagged<T>[]) => list.filter((e) => e.area === undefined).map(untag);
const of = <T>(list: Tagged<T>[], id: string) => list.filter((e) => e.area === id).map(untag);

/** The whole world as one Level, every entity keeping its area tag. */
export interface WorldLevel extends Level {
  props: Tagged<LevelProp>[];
  markers: Tagged<LevelMarker>[];
  triggers: Tagged<LevelTrigger>[];
  dressing: { areas: Tagged<DressingArea>[]; paths: Tagged<PathDressing>[] };
}

/** The area an entity of the world level belongs to (none: shared). */
export function areaOf(e: object): string | undefined {
  return (e as { area?: string }).area;
}

/**
 * The whole world as one Level, in world order (the order the ground is
 * shaped in). Its square is the smallest one around `span` (the areas'
 * squares); detail is decided by the world's site, not by this square.
 */
export function worldLevel(doc: WorldDoc, span: Rect): WorldLevel {
  return {
    version: 1,
    biome: doc.biome,
    terrain: {
      size: Math.max(span.maxX - span.minX, span.maxZ - span.minZ),
      center: [(span.minX + span.maxX) / 2, (span.minZ + span.maxZ) / 2],
      seed: doc.seed,
      patches: doc.patches,
      ...(doc.lake ? { lake: { outline: doc.lake.outline } } : {}),
    },
    paths: doc.paths,
    zones: doc.zones,
    props: doc.props,
    dressing: doc.dressing,
    markers: doc.markers,
    triggers: doc.triggers,
    defaultArtPreset: doc.defaultArtPreset,
  };
}

/** One Level per area, and the shared entities as the world index. */
export function splitWorld(doc: WorldDoc): SplitWorld {
  const world: WorldDef = {
    version: 1,
    maps: doc.areas.map((a) => ({ id: a.id, name: a.name })),
    start: doc.start,
    patches: shared(doc.patches),
    paths: shared(doc.paths),
    zones: shared(doc.zones),
  };
  const maps: Record<string, Level> = {};
  for (const a of doc.areas) {
    const lake = doc.lake?.area === a.id ? { outline: doc.lake.outline } : undefined;
    maps[a.id] = {
      version: 1,
      biome: doc.biome,
      terrain: {
        size: a.size,
        ...(a.center ? { center: a.center } : {}),
        ...(a.playArea ? { playArea: a.playArea } : {}),
        seed: doc.seed,
        patches: of(doc.patches, a.id),
        ...(lake ? { lake } : {}),
      },
      paths: of(doc.paths, a.id),
      zones: of(doc.zones, a.id),
      props: of(doc.props, a.id),
      dressing: { areas: of(doc.dressing.areas, a.id), paths: of(doc.dressing.paths, a.id) },
      markers: of(doc.markers, a.id),
      triggers: of(doc.triggers, a.id),
      defaultArtPreset: doc.defaultArtPreset,
    };
  }
  return { world, maps };
}

/**
 * The world document from the world index and every area's Level (the inverse
 * of splitWorld). Throws when the areas disagree on what the world shares
 * (biome, seed, art preset) or more than one holds a lake.
 */
export function joinWorld(world: WorldDef, maps: Record<string, Level>): WorldDoc {
  const levels = world.maps.map((m) => {
    const l = maps[m.id];
    if (!l) throw new Error(`No level for area "${m.id}"`);
    return { id: m.id, name: m.name, l };
  });
  const first = levels[0]?.l;
  if (!first) throw new Error('The world has no areas');
  for (const { id, l } of levels)
    for (const [what, a, b] of [['biome', l.biome, first.biome], ['terrain.seed', l.terrain.seed, first.terrain.seed], ['defaultArtPreset', l.defaultArtPreset, first.defaultArtPreset]] as const)
      if (a !== b) throw new Error(`Area "${id}": ${what} ${String(a)} differs from the world's ${String(b)}`);
  const lakes = levels.filter((e) => e.l.terrain.lake);
  if (lakes.length > 1) throw new Error(`Only one area may hold the lake (${lakes.map((e) => e.id).join(', ')})`);
  const tag = <T>(id: string, list: T[]): Tagged<T>[] => list.map((e) => ({ area: id, ...e }));
  const each = <T>(pick: (l: Level) => T[]) => levels.flatMap(({ id, l }) => tag(id, pick(l)));
  const lake = lakes[0];
  return {
    version: 2,
    start: world.start,
    biome: first.biome,
    seed: first.terrain.seed,
    defaultArtPreset: first.defaultArtPreset,
    areas: levels.map(({ id, name, l }) => ({
      id,
      name,
      size: l.terrain.size,
      ...(l.terrain.center ? { center: l.terrain.center } : {}),
      ...(l.terrain.playArea ? { playArea: l.terrain.playArea } : {}),
    })),
    ...(lake ? { lake: { area: lake.id, outline: lake.l.terrain.lake!.outline } } : {}),
    patches: [...world.patches, ...each((l) => l.terrain.patches)],
    paths: [...world.paths, ...each((l) => l.paths)],
    zones: [...world.zones, ...each((l) => l.zones)],
    props: each((l) => l.props),
    dressing: { areas: each((l) => l.dressing?.areas ?? []), paths: each((l) => l.dressing?.paths ?? []) },
    markers: each((l) => l.markers),
    triggers: each((l) => l.triggers),
  };
}

/** Only these kinds may be shared (untagged); everything else belongs to an area. */
const SHAREABLE = new Set(['patches', 'paths', 'zones']);

/**
 * Problems with the document (each area's Level is checked too, and the world
 * as a whole). Never throws. Empty means it loads.
 */
export function validateWorldDoc(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return ['world is not an object'];
  const d = value as Partial<WorldDoc>;
  const errors: string[] = [];
  if (d.version !== 2) errors.push('world.version must be 2');
  if (!Array.isArray(d.areas) || d.areas.length === 0) return [...errors, 'world.areas must list at least one area'];
  for (const k of ['patches', 'paths', 'zones', 'props', 'markers', 'triggers'] as const) if (!Array.isArray(d[k])) errors.push(`world.${k} must be an array`);
  if (!d.dressing || !Array.isArray(d.dressing.areas) || !Array.isArray(d.dressing.paths)) errors.push('world.dressing must have areas and paths arrays');
  if (typeof d.seed !== 'number') errors.push('world.seed must be a number');
  if (typeof d.defaultArtPreset !== 'string') errors.push('world.defaultArtPreset must be a string');
  for (const a of d.areas) {
    if (typeof a?.size !== 'number' || !(a.size > 0)) errors.push(`area ${JSON.stringify(a?.id)}: size must be a positive number`);
    if (a?.center !== undefined && !(Array.isArray(a.center) && a.center.length === 2 && a.center.every(Number.isFinite))) errors.push(`area ${JSON.stringify(a?.id)}: center must be [x, z]`);
  }
  if (errors.length) return errors;
  const ids = new Set(d.areas.map((a) => a.id));
  const lists: [string, Tagged<{ id?: string }>[]][] = [
    ['patches', d.patches!],
    ['paths', d.paths!],
    ['zones', d.zones!],
    ['props', d.props!],
    ['markers', d.markers!],
    ['triggers', d.triggers!],
    ['dressing.areas', d.dressing!.areas],
    ['dressing.paths', d.dressing!.paths],
  ];
  for (const [k, list] of lists)
    list.forEach((e, i) => {
      const name = `${k}[${i}]${e?.id ? ` "${e.id}"` : ''}`;
      if (e?.area === undefined) {
        if (!SHAREABLE.has(k)) errors.push(`${name} needs an area`);
      } else if (!ids.has(e.area)) errors.push(`${name}: no area "${e.area}"`);
    });
  if (d.lake && !ids.has(d.lake.area)) errors.push(`lake: no area "${d.lake.area}"`);
  if (errors.length) return errors;
  const { world, maps } = splitWorld(d as WorldDoc);
  for (const [id, l] of Object.entries(maps)) errors.push(...validateLevel(l).map((e) => `area "${id}": ${e}`));
  errors.push(...validateWorld(world, maps));
  return errors;
}
