/**
 * Hand-written validator for level.json: returns readable errors ("props[3]
 * (rock_2).scale must be > 0"), never throws. Pure: no Three.js. The game
 * refuses to start on errors; the editor refuses to save.
 */
import { PATH_SURFACES, type Level } from './levelTypes';

const BIOMES = ['pineMeadow', 'californiaFoothills'];
const MARKER_KINDS = ['playerSpawn', 'actorSpawn', 'cameraPoint', 'arrival', 'vehicleSpot'];
const TRIGGER_SHAPES = ['box', 'sphere'];

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every(isNum);

export function validateLevel(data: unknown): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(msg);
  if (!isObj(data)) return ['level is not an object'];
  const d = data;

  if (d.version !== 1) err(`version must be 1 (got ${JSON.stringify(d.version)})`);
  if (!BIOMES.includes(d.biome as string)) err(`biome must be one of ${BIOMES.join(', ')}`);
  if (typeof d.defaultArtPreset !== 'string') err('defaultArtPreset must be a string');

  const t = d.terrain;
  if (!isObj(t)) err('terrain must be an object');
  else {
    if (!isNum(t.size) || t.size <= 0) err('terrain.size must be a number > 0');
    if (t.center !== undefined && !isVec(t.center, 2)) err('terrain.center must be [x, z]');
    if (!isNum(t.seed)) err('terrain.seed must be a number');
    if (t.playArea !== undefined) {
      if (!Array.isArray(t.playArea) || t.playArea.length < 3 || !t.playArea.every((p) => isVec(p, 2))) err('terrain.playArea must be 3 or more [x, z] points');
      else if (isNum(t.size)) {
        const [cx, cz] = isVec(t.center, 2) ? (t.center as number[]) : [0, 0];
        const h = (t.size as number) / 2;
        const out = (t.playArea as number[][]).find(([x, z]) => Math.abs(x - cx) > h || Math.abs(z - cz) > h);
        if (out) err(`terrain.playArea point [${out.join(', ')}] is outside the map's square`);
      }
    }
    if (!Array.isArray(t.patches)) err('terrain.patches must be an array');
    if (t.lake !== undefined) {
      if (!isObj(t.lake) || !Array.isArray(t.lake.outline) || t.lake.outline.length < 3 || !t.lake.outline.every((p) => isVec(p, 2))) {
        err('terrain.lake.outline must be 3 or more [x, z] points');
      }
    }
  }

  /** Check an array of objects with unique string ids; `each` checks one item. */
  const list = (key: string, arr: unknown, each: (o: Obj, at: string) => void) => {
    if (!Array.isArray(arr)) return err(`${key} must be an array`);
    const seen = new Set<string>();
    arr.forEach((o, i) => {
      if (!isObj(o)) return err(`${key}[${i}] must be an object`);
      const id = o.id;
      const at = typeof id === 'string' ? `${key}[${i}] (${id})` : `${key}[${i}]`;
      if (typeof id !== 'string' || id.length === 0) err(`${at}.id must be a non-empty string`);
      else if (seen.has(id)) err(`${at}: duplicate id "${id}"`);
      else seen.add(id);
      each(o, at);
    });
  };

  list('paths', d.paths, (o, at) => {
    if (!Array.isArray(o.points) || o.points.length < 2 || !o.points.every((p) => isVec(p, 2))) err(`${at}.points must be 2 or more [x, z] points`);
    if (!isNum(o.width) || o.width <= 0) err(`${at}.width must be > 0`);
    if (o.surface !== undefined && !PATH_SURFACES.includes(o.surface as never)) err(`${at}.surface must be one of ${PATH_SURFACES.join(', ')}`);
    if (o.markings !== undefined && typeof o.markings !== 'boolean') err(`${at}.markings must be true or false`);
    if (o.lines !== undefined && typeof o.lines !== 'boolean') err(`${at}.lines must be true or false`);
    if (o.smooth !== undefined && !(typeof o.smooth === 'number' && o.smooth >= 0)) err(`${at}.smooth must be a number of metres (0 or more)`);
    if (o.culdesac !== undefined && typeof o.culdesac !== 'boolean') err(`${at}.culdesac must be true or false`);
    if (o.driveway !== undefined && typeof o.driveway !== 'boolean') err(`${at}.driveway must be true or false`);
    if (o.sidewalk !== undefined && !(typeof o.sidewalk === 'number' && o.sidewalk >= 0)) err(`${at}.sidewalk must be a number of metres (0 or more)`);
    if (o.look !== undefined) {
      if (typeof o.look !== 'string' || !o.look) err(`${at}.look must name a look`);
      if (o.surface === 'paved') err(`${at}.look is for dirt and gravel paths, not paved ones`);
    }
    if (o.parking !== undefined) {
      const pk = o.parking as Record<string, unknown>;
      if (!isObj(pk)) err(`${at}.parking must be an object`);
      else {
        if (o.surface !== 'paved') err(`${at}.parking is for paved paths`);
        if (pk.aisle !== undefined && !(isNum(pk.aisle) && pk.aisle > 0)) err(`${at}.parking.aisle must be a number of metres (> 0)`);
        if (pk.stall !== undefined && !(isVec(pk.stall, 2) && (pk.stall as number[]).every((v) => v > 0))) err(`${at}.parking.stall must be [width, depth] in metres`);
      }
    }
  });
  list('zones', d.zones, (o, at) => {
    if (!Array.isArray(o.polygon) || o.polygon.length < 3 || !o.polygon.every((p) => isVec(p, 2))) err(`${at}.polygon must be 3 or more [x, z] points`);
    if (!isObj(o.species)) err(`${at}.species must be an object`);
    if (!isNum(o.density)) err(`${at}.density must be a number`);
    if (!isNum(o.seed)) err(`${at}.seed must be a number`);
  });
  list('props', d.props, (o, at) => {
    if (typeof o.type !== 'string' || !o.type) err(`${at}.type must be a non-empty string`);
    if (!isVec(o.position, 3)) err(`${at}.position must be [x, y, z]`);
    if (!isNum(o.rotationY)) err(`${at}.rotationY must be a number`);
    if (!isNum(o.scale) || o.scale <= 0) err(`${at}.scale must be > 0`);
    if (o.params !== undefined && !isObj(o.params)) err(`${at}.params must be an object`);
    if (o.type === 'kit' && (!isObj(o.params) || typeof o.params.model !== 'string')) err(`${at}: kit props need params.model`);
  });
  list('markers', d.markers, (o, at) => {
    if (!MARKER_KINDS.includes(o.kind as string)) err(`${at}.kind must be one of ${MARKER_KINDS.join(', ')}`);
    if (!isVec(o.position, 3)) err(`${at}.position must be [x, y, z]`);
    if (o.rotationY !== undefined && !isNum(o.rotationY)) err(`${at}.rotationY must be a number`);
  });
  list('triggers', d.triggers, (o, at) => {
    if (!TRIGGER_SHAPES.includes(o.shape as string)) err(`${at}.shape must be box or sphere`);
    if (!isVec(o.position, 3)) err(`${at}.position must be [x, y, z]`);
    const n = o.shape === 'sphere' ? 1 : 3;
    if (!isVec(o.size, n) || !(o.size as number[]).every((v) => v > 0)) err(`${at}.size must be ${n === 1 ? '[radius]' : '[x, y, z]'}, all > 0`);
    if (!Array.isArray(o.tags) || !o.tags.every((g) => typeof g === 'string')) err(`${at}.tags must be strings`);
  });
  if (d.dressing !== undefined) {
    if (!isObj(d.dressing)) err('dressing must be an object');
    else {
      list('dressing.areas', d.dressing.areas, (o, at) => {
        if (!isVec(o.center, 2)) err(`${at}.center must be [x, z]`);
        if (!isNum(o.radius) || o.radius <= 0) err(`${at}.radius must be > 0`);
        if (!isNum(o.seed)) err(`${at}.seed must be a number`);
        if (!Array.isArray(o.layers)) err(`${at}.layers must be an array`);
      });
      list('dressing.paths', d.dressing.paths, (o, at) => {
        if (typeof o.path !== 'string') err(`${at}.path must be a path id or "@lake"`);
        if (!isObj(o.models)) err(`${at}.models must be an object`);
      });
    }
  }
  return errors;
}

/** Validate and return the level typed, or throw with every error listed. */
export function assertLevel(data: unknown, name = 'level.json'): Level {
  const errors = validateLevel(data);
  if (errors.length) throw new Error(`${name} is invalid:\n  ${errors.join('\n  ')}`);
  return data as Level;
}
