/**
 * Fire scene data: what is burning, where, and how hard. Fires are authored,
 * not simulated: each stage of the game sets areas and their state, and the
 * fire system draws them (flames, smoke, embers, burn scars, glow, haze).
 *
 * Coordinates are world metres (x east, z south), like the maps. An area may
 * lie on any map: the loaded map draws it in full where it overlaps its
 * square; elsewhere it shows from afar (smoke columns, a coarse burn scar,
 * distant flames).
 *
 * Pure: no Three.js.
 */
export type Vec2 = [number, number];

export type FireShape =
  | { kind: 'circle'; center: Vec2; radius: number }
  /** A closed polygon (do not repeat the first point). */
  | { kind: 'polygon'; points: Vec2[] };

/**
 * - `burning`: open flame (and char under it)
 * - `smouldering`: burned out with embers and thin smoke
 * - `burned`: cold black scar, no smoke
 * - `scorched`: singed (browned foliage, dark ground), never burned through
 */
export type FireState = 'burning' | 'smouldering' | 'burned' | 'scorched';

export const FIRE_STATES: readonly FireState[] = ['burning', 'smouldering', 'burned', 'scorched'];

export interface FireArea {
  id: string;
  shape: FireShape;
  state: FireState;
  /** 0..1: flame height and density, glow, smoke. Default 0.7. */
  intensity?: number;
  /** 0..1: how much of the area is alight (patchy fire below 1). Default 1. */
  coverage?: number;
  /** Ragged edge width in metres (noise on the outline). Default config.fire.edgeNoise. */
  edge?: number;
  /** Scorch ring outside the area, metres. Default config.fire.fringe. */
  fringe?: number;
  /** Smoke column scale (0 = none). Default by state and intensity. */
  smoke?: number;
  /** Flame height multiplier (a burning building's flames climb over its roof). Default 1. */
  flameScale?: number;
  /** The player can put it out (spot fires, small fires). Default false. */
  extinguishable?: boolean;
  /** Multiplies how much suppression it takes (bigger = harder). Default 1. */
  resistance?: number;
  /**
   * Reveal: the state change sweeps out from this point over the transition
   * (an ignition that spreads, a fire burning out from one side), instead of
   * fading everywhere at once.
   */
  spreadFrom?: Vec2;
}

/** A smoke column on its own (a fire beyond the maps, a report on the horizon). */
export interface SmokeColumn {
  id: string;
  position: Vec2;
  /** Top of the column above the ground, metres. Default config.fire.smoke.columnHeight. */
  height?: number;
  /** Base radius in metres. Default config.fire.smoke.columnRadius. */
  radius?: number;
  /** 0..1 density. Default 0.8. */
  intensity?: number;
  /** Lit from below by flames (night glow). Default 0.5. */
  glow?: number;
}

export interface FireWind {
  /** Direction the wind blows TOWARD, degrees clockwise from north (-z). */
  direction: number;
  /** m/s. Leans smoke columns and embers. */
  speed: number;
}

export interface FireScene {
  id: string;
  /** What the scene shows, for readers of the data (the debug panel lists ids, as with engine spots). */
  name?: string;
  wind?: FireWind;
  /** 0..1 smoke haze over the whole sky (on top of the automatic haze near fire). */
  haze?: number;
  areas: FireArea[];
  columns?: SmokeColumn[];
}

export interface FireSceneFile {
  version: 1;
  scenes: FireScene[];
}

/** Wind direction (degrees toward, from north) as a unit x/z vector. */
export function windVector(w: FireWind): Vec2 {
  const a = (w.direction * Math.PI) / 180;
  return [Math.sin(a), -Math.cos(a)];
}

/** Problems with a scene, as readable strings (empty = valid). */
export function validateFireScene(s: FireScene): string[] {
  const out: string[] = [];
  const where = `scene "${s.id}"`;
  if (!s.id) out.push('scene without an id');
  const ids = new Set<string>();
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const unit = (v: number | undefined, name: string, id: string) => {
    if (v !== undefined && (!num(v) || v < 0 || v > 1)) out.push(`${where}: ${id}.${name} must be 0..1`);
  };
  const vec = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(num);
  for (const a of s.areas ?? []) {
    if (!a.id) out.push(`${where}: area without an id`);
    if (ids.has(a.id)) out.push(`${where}: duplicate id "${a.id}"`);
    ids.add(a.id);
    if (!FIRE_STATES.includes(a.state)) out.push(`${where}: ${a.id} has unknown state "${String(a.state)}"`);
    const sh = a.shape;
    if (!sh) out.push(`${where}: ${a.id} has no shape`);
    else if (sh.kind === 'circle') {
      if (!vec(sh.center) || !num(sh.radius) || sh.radius <= 0) out.push(`${where}: ${a.id} circle needs center [x, z] and radius > 0`);
    } else if (sh.kind === 'polygon') {
      if (!Array.isArray(sh.points) || sh.points.length < 3 || !sh.points.every(vec)) out.push(`${where}: ${a.id} polygon needs 3+ [x, z] points`);
    } else out.push(`${where}: ${a.id} has unknown shape kind`);
    unit(a.intensity, 'intensity', a.id);
    unit(a.coverage, 'coverage', a.id);
    if (a.flameScale !== undefined && (!num(a.flameScale) || a.flameScale <= 0)) out.push(`${where}: ${a.id}.flameScale must be > 0`);
    if (a.resistance !== undefined && (!num(a.resistance) || a.resistance <= 0)) out.push(`${where}: ${a.id}.resistance must be > 0`);
    if (a.spreadFrom !== undefined && !vec(a.spreadFrom)) out.push(`${where}: ${a.id}.spreadFrom must be [x, z]`);
  }
  for (const c of s.columns ?? []) {
    if (!c.id) out.push(`${where}: column without an id`);
    if (ids.has(c.id)) out.push(`${where}: duplicate id "${c.id}"`);
    ids.add(c.id);
    if (!vec(c.position)) out.push(`${where}: column ${c.id} needs position [x, z]`);
    unit(c.intensity, 'intensity', c.id);
    unit(c.glow, 'glow', c.id);
  }
  if (s.haze !== undefined && (!num(s.haze) || s.haze < 0 || s.haze > 1)) out.push(`${where}: haze must be 0..1`);
  if (s.wind && (!num(s.wind.direction) || !num(s.wind.speed) || s.wind.speed < 0)) out.push(`${where}: wind needs direction and speed >= 0`);
  return out;
}
