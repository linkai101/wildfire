/**
 * A scene as data (src/data/scenes/<id>.json): a list of waypoints the
 * player goes through in order, each with what is said there. src/story/sceneScript.ts plays
 * one; the scene editor (src/editor/) edits one. Pure: types, a validator
 * and the saved format, no Three.js, no DOM.
 *
 * The player starts at the first waypoint. A waypoint's type says how they
 * go on to the next: led along at a walk, free to walk there themselves (in
 * an area, if it has bounds), or a cut (a fade); the last is the end. When
 * the scene has a path and both ends of a leg are on it, the leg follows the
 * path; otherwise it is a straight line. A waypoint can start conversations,
 * queue them behind what is on the radio or wait for it, and turn the view
 * to a point. A cut fades as soon as the radio is quiet.
 *
 * A scene also says what the world is like: `setup` (the time of day, the
 * fire, the fire engine, interactions that do not work) as it begins, and a
 * waypoint's `set` changes it on arriving there. A free waypoint can have a
 * `goal` other than walking to the next (using something, looking at
 * something, taking a fire finder reading, a while passing).
 *
 * Its end says what follows (`next`): the scene to go on to, straight on from
 * where the player is or after a fade; with none, free roam.
 *
 * Its `kind`: a `mission` (numbered as a chapter), a `scene` (in the story,
 * not numbered: the prologue) or an `extra` (outside the story: listed after
 * it in the menus, never saved as progress; free roam in a world it sets up).
 *
 * A waypoint can show pages first (`pages`: words on a field of colour, the
 * world out of sight, src/story/pages.ts): a prologue. A conversation can be
 * said in person (`inPerson`: no radio on screen), by someone stood in the
 * world (`actors` in the world state: people at `actorSpawn` markers, to be
 * talked to with E: the trigger `actor:<id>`).
 */
import { config } from '../config';
import type { Vec2 } from './pathProgress';
import type { Choice, Line } from './radio';
import type { Page } from './pages';

export interface SceneFile {
  id: string;
  /** Shown on the title card and in the menu. */
  title: string;
  kind: SceneKind;
  /** A level path the legs follow (where both their waypoints are on it). */
  path?: string;
  /** The guided walking pace (m/s, before the slope's effect). */
  pace: number;
  /** The world as the scene begins: anything left out is the default (the world's preset, no fire, no engine, nothing locked). */
  setup?: WorldState;
  waypoints: Waypoint[];
}

/** A mission (a numbered chapter), a scene in the story (not numbered), or an extra (outside the story). */
export type SceneKind = 'mission' | 'scene' | 'extra';
export const SCENE_KINDS: SceneKind[] = ['mission', 'scene', 'extra'];

/**
 * What follows a scene, said at its end (the last waypoint's `next`): the scene to go on to, and how.
 *  - `here`: straight on, at once, from where the player stands (not moved, no fade; its title card shows).
 *    For a scene that begins where this one ends; farther than `story.chainReach` m from its first waypoint,
 *    it goes as `fade`. Its `setup.blend` blends the time of day in.
 *  - `fade`: a fade to dark, the world and the player put as that scene begins, a fade back in (later, elsewhere).
 * With no `next`, play goes on in free roam.
 */
export interface NextScene {
  scene: string;
  transition: Transition;
}
export type Transition = 'here' | 'fade';
export const TRANSITIONS: readonly Transition[] = ['here', 'fade'];

/** How `next` follows `from` as it ends, the player standing at `at`: straight on, after a fade, or not (null: `from` does not go on to it). */
export function followOn(from: SceneFile, next: SceneFile | undefined, at: Vec2, reach = config.story.chainReach): Transition | null {
  const n = from.waypoints.at(-1)?.next;
  if (!n || !next || next.id !== n.scene || !next.waypoints.length) return null;
  const [x, z] = next.waypoints[0].at;
  return n.transition === 'here' && Math.hypot(x - at[0], z - at[1]) <= reach ? 'here' : 'fade';
}

/**
 * What the world is like: the time of day, the fire, the fire engine, interactions that do not work. In a scene's
 * `setup`, what is left out is the default; in a waypoint's `set`, what is left out stays as it is.
 */
export interface WorldState {
  /** The art preset (time of day: src/data/art-presets.json); null: the world's default. */
  preset?: string | null;
  /** Seconds the preset takes to blend in (none or 0: at once). */
  blend?: number;
  /** A fire scene (src/data/fire-scenes.json); null: no fire anywhere. */
  fire?: string | null;
  /** The fire engine parked at a vehicle spot; null: off the map. */
  engine?: string | null;
  /** Interactions (trigger ids) that do not work; empty: every one works. */
  lock?: string[];
  /** People (config.story.actors) and where they stand: an `actorSpawn` marker; null: not about. In a `set`, those left out stay. */
  actors?: Record<string, string | null>;
}

/** What the fire engine offers to use (src/hose/HoseSystem.ts, src/vehicles/DriveSystem.ts): a goal can be to use one. */
export const ENGINE_TARGETS = ['engine:drive', 'engine:reel', 'engine:intake'] as const;

/** The trigger id that talks to a person (config.story.actors). */
export const actorTarget = (id: string) => `actor:${id}`;
export const ACTOR_IDS = Object.keys(config.story.actors);

/** Everything a `use` goal can name besides the level's triggers: the engine's parts, the people. */
export const OTHER_TARGETS: string[] = [...ENGINE_TARGETS, ...ACTOR_IDS.map(actorTarget)];

/**
 * What takes the player on from a free waypoint, besides walking to the next (the default): using an interaction
 * (`use`, a trigger id, an engine part or a person: OTHER_TARGETS); looking at a point (`look`, x, height above the
 * ground, z) once the radio is quiet; taking a fire finder reading on a place (`sight`, x, z) within `within`
 * degrees; `wait` seconds passing there, with the radio quiet; driving the engine to a place (`drive`, x, z, within
 * `within` m); or a fire area of the scene's fire put out (`out`, its id).
 */
export type Goal =
  | { use: string }
  | { look: [number, number, number] }
  | { sight: Vec2; within?: number }
  | { wait: number }
  | { drive: Vec2; within?: number }
  | { out: string };

export const GOAL_KINDS = ['use', 'look', 'sight', 'wait', 'drive', 'out'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

export function goalKind(g: Goal): GoalKind {
  return GOAL_KINDS.find((k) => k in g)!;
}

export interface ConversationData {
  /** What is said first (none: it opens with the choices). */
  lines: Line[];
  /** Up to three answers (picked with the up and down arrows). */
  choices?: Choice[];
  /** Ask at least one of the choices, then as many more as the player likes (see radio.ts). */
  many?: boolean;
  /** Said face to face, not over the radio (no radio on screen). */
  inPerson?: boolean;
}

/** How the player goes on from a waypoint to the next. */
export type WaypointType = 'walk' | 'free' | 'cut' | 'end';

export interface Waypoint {
  /** Where it is: x, z. */
  at: Vec2;
  /** Standing on a floor this high above the ground (a lookout's deck), m. */
  up?: number;
  type: WaypointType;
  /** What is said here: the conversations it starts. */
  talk?: Talk[];
  /** Arriving while the radio still talks: hold the player here until it is quiet, then start this waypoint's
   * conversations. Without it they queue behind what is on the radio and the walk goes on. */
  wait?: boolean;
  /** Walk: hold the player here until this waypoint's conversations (those on arriving) are over, then walk on. */
  stay?: boolean;
  /** Turn the view to this point (x, height above the ground, z) here and on the way to the next waypoint. */
  look?: [number, number, number];
  /** Pages shown on arriving, the world out of sight (a prologue); the waypoint's conversations start after them. */
  pages?: Page[];
  /** Free: the area the player is held in until they reach the next waypoint. */
  bounds?: Vec2[];
  /** Free: show the way to the next waypoint (a beacon, motes), or to the goal, once the radio is quiet. */
  hint?: boolean;
  /** Free: what takes the player on (none: walking to the next waypoint). */
  goal?: Goal;
  /** Free, walking on: the next counts as reached this near (m; default config.story.guide.reach). */
  near?: number;
  /** Changes to the world on arriving here. */
  set?: WorldState;
  /** The end: the scene that follows, and how (none: free roam). */
  next?: NextScene;
}

/**
 * A conversation a waypoint starts: on arriving there, `after` seconds later, or when the player keeps pushing
 * at the edge of its bounds. Each plays once, and (but on arriving) only when the radio is quiet and the player
 * has not reached the next waypoint yet. Its `name` is unique in the scene (the radio and the answers given go
 * by it).
 */
export interface Talk extends ConversationData {
  name: string;
  after?: number;
  edge?: boolean;
  /** At a waypoint whose goal is a sight: each time a reading misses (it plays again for each miss). */
  miss?: boolean;
}

/** Every conversation in the scene, in order, with the waypoint that starts it. */
export function sceneTalks(f: SceneFile): { talk: Talk; waypoint: number }[] {
  return (f.waypoints ?? []).flatMap((w, i) => (w.talk ?? []).map((talk) => ({ talk, waypoint: i })));
}

export const WAYPOINT_TYPES: WaypointType[] = ['walk', 'free', 'cut', 'end'];

/** What a scene can refer to in the world; unchecked when left out. */
export interface WorldRefs {
  paths?: Set<string>;
  /** Art presets, fire scenes, vehicle spots and triggers by id. */
  presets?: Set<string>;
  fires?: Set<string>;
  spots?: Set<string>;
  triggers?: Set<string>;
  /** Scene ids (what an end can go on to). */
  scenes?: Set<string>;
  /** `actorSpawn` markers (where people stand). */
  actorSpots?: Set<string>;
}

/** Everything wrong with a scene file, as "where: what" lines (empty: it is fine). */
export function validateScene(f: SceneFile, world: WorldRefs = {}): string[] {
  const errs: string[] = [];
  const err = (where: string, what: string) => errs.push(`${where}: ${what}`);
  const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const isPt = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every(isNum);
  if (!f || typeof f !== 'object') return ['scene: not an object'];
  if (!/^[a-z0-9][a-z0-9-_]*$/.test(f.id ?? '')) err('id', 'lowercase letters, digits, - and _ only');
  if (!f.title?.trim()) err('title', 'missing');
  if (!SCENE_KINDS.includes(f.kind)) err('kind', SCENE_KINDS.join(', '));
  const { minPace, maxPace } = config.story.guide;
  if (!isNum(f.pace) || f.pace < minPace || f.pace > maxPace) err('pace', `${minPace} to ${maxPace} m/s (a walk is ${config.player.walkSpeed})`);
  if (f.path !== undefined && world.paths && !world.paths.has(f.path)) err('path', `no path "${f.path}"`);
  const known = (where: string, what: string, id: string, ids?: Set<string>) => {
    if (typeof id !== 'string' || !id) err(where, `a ${what} id`);
    else if (ids && !ids.has(id)) err(where, `no ${what} "${id}"`);
  };
  const state = (where: string, s: WorldState | undefined) => {
    if (s === undefined) return;
    if (!s || typeof s !== 'object') return err(where, 'an object');
    for (const k of Object.keys(s)) if (!['preset', 'blend', 'fire', 'engine', 'lock', 'actors'].includes(k)) err(`${where}.${k}`, 'not a setting');
    if (s.preset != null) known(`${where}.preset`, 'art preset', s.preset, world.presets);
    if (s.blend !== undefined && (!isNum(s.blend) || s.blend < 0)) err(`${where}.blend`, '0 or more seconds');
    if (s.blend && s.preset === undefined) err(`${where}.blend`, 'blends a preset: set one');
    if (s.fire != null) known(`${where}.fire`, 'fire scene', s.fire, world.fires);
    if (s.engine != null) known(`${where}.engine`, 'vehicle spot', s.engine, world.spots);
    if (s.lock !== undefined) {
      if (!Array.isArray(s.lock)) err(`${where}.lock`, 'a list of trigger ids');
      // A trigger, an engine part or a person (`actor:hank`: not to be talked to).
      else s.lock.forEach((id, i) => (OTHER_TARGETS.includes(id) ? null : known(`${where}.lock[${i}]`, 'trigger', id, world.triggers)));
    }
    if (s.actors !== undefined) {
      if (!s.actors || typeof s.actors !== 'object' || Array.isArray(s.actors)) err(`${where}.actors`, 'an object: person -> actorSpawn marker (or null)');
      else
        for (const [who, at] of Object.entries(s.actors)) {
          if (!ACTOR_IDS.includes(who)) err(`${where}.actors.${who}`, `no such person (config.story.actors: ${ACTOR_IDS.join(', ')})`);
          if (at !== null) known(`${where}.actors.${who}`, 'actorSpawn marker', at, world.actorSpots);
        }
    }
  };
  state('setup', f.setup);

  const line = (where: string, l: Line) => {
    if (!l?.who?.trim()) err(where, 'no name');
    if (!l?.text?.trim()) err(where, 'no text');
    else if (/^\(a (long )?beat\)/i.test(l.text)) err(`${where}.text`, 'a pause is the line\'s pause (s), not "(a beat)"');
    if (l?.pause !== undefined && (!isNum(l.pause) || l.pause < 0)) err(`${where}.pause`, '0 or more seconds');
  };
  const conversation = (w: string, c: ConversationData) => {
    if (!Array.isArray(c.lines)) err(w, 'no lines');
    else if (c.lines.length === 0 && !c.choices?.length) err(w, 'nothing said: a line or a choice');
    else c.lines.forEach((l, i) => line(`${w}.lines[${i}]`, l));
    if (c.choices) {
      if (c.choices.length < 1 || c.choices.length > 3) err(`${w}.choices`, 'one to three');
      c.choices.forEach((ch, i) => {
        line(`${w}.choices[${i}]`, ch);
        (ch.reply ?? []).forEach((l, j) => line(`${w}.choices[${i}].reply[${j}]`, l));
      });
    }
    if (c.many && !c.choices?.length) err(`${w}.many`, 'needs choices');
    if (c.inPerson !== undefined && typeof c.inPerson !== 'boolean') err(`${w}.inPerson`, 'true or false');
  };
  const names = new Set<string>();

  const wps = f.waypoints ?? [];
  if (wps.length === 0) err('waypoints', 'at least one');
  wps.forEach((p, i) => {
    const w = `waypoints[${i}]`;
    const last = i === wps.length - 1;
    if (!isPt(p.at)) err(`${w}.at`, '[x, z]');
    if (!WAYPOINT_TYPES.includes(p.type)) err(`${w}.type`, WAYPOINT_TYPES.join(', '));
    else if (last && p.type !== 'end') err(`${w}.type`, 'the last waypoint is the end');
    else if (!last && p.type === 'end') err(`${w}.type`, 'only the last waypoint is the end');
    (p.talk ?? []).forEach((t, j) => {
      if (!/^[A-Za-z0-9][A-Za-z0-9-_]*$/.test(t.name ?? '')) err(`${w}.talk[${j}].name`, 'letters, digits, - and _ only');
      else if (names.has(t.name)) err(`${w}.talk[${j}].name`, `"${t.name}" is used twice`);
      names.add(t.name);
      conversation(`${w}.talk[${j}]`, t);
      if (t.after !== undefined && (!isNum(t.after) || t.after < 0)) err(`${w}.talk[${j}].after`, '0 or more');
      if (t.edge && !p.bounds) err(`${w}.talk[${j}]`, 'at the edge needs bounds');
      if (t.miss && !(p.goal && 'sight' in p.goal)) err(`${w}.talk[${j}].miss`, 'needs a sight goal');
      if (t.miss && (t.after !== undefined || t.edge)) err(`${w}.talk[${j}].miss`, 'not with after or edge');
    });
    if (p.pages !== undefined) {
      if (!Array.isArray(p.pages) || !p.pages.length) err(`${w}.pages`, 'a list of pages');
      else
        p.pages.forEach((pg, j) => {
          const at = `${w}.pages[${j}]`;
          if (!pg?.text?.trim()) err(at, 'no text');
          if (pg.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(pg.color)) err(`${at}.color`, 'a colour, #rrggbb');
          if (pg.choices !== undefined) {
            if (!Array.isArray(pg.choices) || pg.choices.length < 1 || pg.choices.length > 3) err(`${at}.choices`, 'one to three');
            else
              pg.choices.forEach((ch, k) => {
                if (!ch?.text?.trim()) err(`${at}.choices[${k}]`, 'no text');
                if (ch.fill !== undefined && (typeof ch.fill !== 'string' || !ch.fill.trim())) err(`${at}.choices[${k}].fill`, 'the words it types in');
                (ch.then ?? []).forEach((t, m) => typeof t === 'string' && t.trim() ? null : err(`${at}.choices[${k}].then[${m}]`, 'no text'));
              });
            if (!/^[A-Za-z0-9][A-Za-z0-9-_]*$/.test(pg.name ?? '')) err(`${at}.name`, 'a page with choices has a name (letters, digits, - and _)');
            else if (names.has(pg.name!)) err(`${at}.name`, `"${pg.name}" is used twice`);
            else names.add(pg.name!);
          } else if (pg.name !== undefined) err(`${at}.name`, 'only a page with choices has a name');
        });
    }
    if (p.up !== undefined && (!isNum(p.up) || p.up < 0)) err(`${w}.up`, '0 or more metres');
    if (p.stay !== undefined && (p.type !== 'walk' || typeof p.stay !== 'boolean')) err(`${w}.stay`, 'true or false, on a walk waypoint');
    if (p.near !== undefined && (p.type !== 'free' || !isNum(p.near) || p.near <= 0)) err(`${w}.near`, 'more than 0 m, on a free waypoint');
    if (p.next !== undefined) {
      const n = p.next;
      if (p.type !== 'end') err(`${w}.next`, 'only the end says what follows');
      else if (!n || typeof n !== 'object') err(`${w}.next`, 'an object');
      else {
        known(`${w}.next.scene`, 'scene', n.scene, world.scenes);
        if (n.scene === f.id) err(`${w}.next.scene`, 'not itself');
        if (!TRANSITIONS.includes(n.transition)) err(`${w}.next.transition`, `one of ${TRANSITIONS.join(', ')}`);
      }
    }
    if (p.goal !== undefined) {
      const g = p.goal as Record<string, unknown>;
      const kinds = GOAL_KINDS.filter((k) => k in g);
      if (p.type !== 'free') err(`${w}.goal`, 'only a free waypoint has a goal');
      else if (kinds.length !== 1) err(`${w}.goal`, `one of ${GOAL_KINDS.join(', ')}`);
      else if (kinds[0] === 'use') {
        if (!OTHER_TARGETS.includes(g.use as string)) known(`${w}.goal.use`, 'trigger', g.use as string, world.triggers);
      }
      else if (kinds[0] === 'look' && (!Array.isArray(g.look) || g.look.length !== 3 || !g.look.every(isNum))) err(`${w}.goal.look`, '[x, height, z]');
      else if (kinds[0] === 'sight') {
        if (!isPt(g.sight)) err(`${w}.goal.sight`, '[x, z]');
        if (g.within !== undefined && (!isNum(g.within) || (g.within as number) <= 0)) err(`${w}.goal.within`, 'more than 0 degrees');
      } else if (kinds[0] === 'wait' && (!isNum(g.wait) || (g.wait as number) < 0)) err(`${w}.goal.wait`, '0 or more seconds');
      else if (kinds[0] === 'drive') {
        if (!isPt(g.drive)) err(`${w}.goal.drive`, '[x, z]');
        if (g.within !== undefined && (!isNum(g.within) || (g.within as number) <= 0)) err(`${w}.goal.within`, 'more than 0 m');
      } else if (kinds[0] === 'out' && (typeof g.out !== 'string' || !g.out)) err(`${w}.goal.out`, 'a fire area id');
      if (p.near !== undefined) err(`${w}.near`, 'only when walking on (no goal)');
    }
    state(`${w}.set`, p.set);
    if (p.look !== undefined && (!Array.isArray(p.look) || p.look.length !== 3 || !p.look.every(isNum))) err(`${w}.look`, '[x, height, z]');
    if (p.bounds !== undefined) {
      if (p.type !== 'free') err(`${w}.bounds`, 'only a free waypoint holds the player in an area');
      else if (!Array.isArray(p.bounds) || p.bounds.length < 3 || !p.bounds.every(isPt)) err(`${w}.bounds`, 'at least 3 [x, z] corners');
    }
    if (p.hint && p.type !== 'free') err(`${w}.hint`, 'only a free waypoint shows the way');
  });
  return errs;
}

/** Distance from (x, z) to the nearest edge of a polygon. */
export function edgeDistance(poly: Vec2[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
    const ux = bx - ax, uz = bz - az, len2 = ux * ux + uz * uz || 1;
    const k = Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / len2));
    best = Math.min(best, Math.hypot(ax + ux * k - x, az + uz * k - z));
  }
  return best;
}

/** A scene file as saved: two-space indents, with anything short enough on one line (stable, readable diffs). */
export function formatScene(f: SceneFile, width = 110): string {
  const inline = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
    if (v !== null && typeof v === 'object')
      return `{${Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x !== undefined)
        .map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`)
        .join(', ')}}`;
    return JSON.stringify(v) ?? 'null';
  };
  const out = (v: unknown, indent: string, lead: number): string => {
    const one = inline(v);
    if (v === null || typeof v !== 'object' || one.length + indent.length + lead <= width) return one;
    const inner = indent + '  ';
    if (Array.isArray(v)) return `[\n${v.map((x) => inner + out(x, inner, 0)).join(',\n')}\n${indent}]`;
    const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
    return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${out(x, inner, k.length + 4)}`).join(',\n')}\n${indent}}`;
  };
  return out(f, '', 0) + '\n';
}
