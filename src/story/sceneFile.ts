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
 */
import { config } from '../config';
import type { Vec2 } from './pathProgress';
import type { Choice, Line } from './radio';

export interface SceneFile {
  id: string;
  /** Shown on the title card and in the menu. */
  title: string;
  kind: 'mission' | 'scene';
  /** A level path the legs follow (where both their waypoints are on it). */
  path?: string;
  /** The guided walking pace (m/s, before the slope's effect). */
  pace: number;
  waypoints: Waypoint[];
}

export interface ConversationData {
  /** What is said first (none: it opens with the choices). */
  lines: Line[];
  /** Up to three answers (the number keys). */
  choices?: Choice[];
  /** Ask at least one of the choices, then as many more as the player likes (see radio.ts). */
  many?: boolean;
}

/** How the player goes on from a waypoint to the next. */
export type WaypointType = 'walk' | 'free' | 'cut' | 'end';

export interface Waypoint {
  /** Where it is: x, z. */
  at: Vec2;
  type: WaypointType;
  /** What is said here: the conversations it starts. */
  talk?: Talk[];
  /** Arriving while the radio still talks: hold the player here until it is quiet, then start this waypoint's
   * conversations. Without it they queue behind what is on the radio and the walk goes on. */
  wait?: boolean;
  /** Turn the view to this point (x, height above the ground, z) here and on the way to the next waypoint. */
  look?: [number, number, number];
  /** Free: the area the player is held in until they reach the next waypoint. */
  bounds?: Vec2[];
  /** Free: show the way to the next waypoint (a beacon, motes) once the radio is quiet. */
  hint?: boolean;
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
}

/** Every conversation in the scene, in order, with the waypoint that starts it. */
export function sceneTalks(f: SceneFile): { talk: Talk; waypoint: number }[] {
  return (f.waypoints ?? []).flatMap((w, i) => (w.talk ?? []).map((talk) => ({ talk, waypoint: i })));
}

export const WAYPOINT_TYPES: WaypointType[] = ['walk', 'free', 'cut', 'end'];

/** What a scene can refer to in the world; unchecked when left out. */
export interface WorldRefs {
  paths?: Set<string>;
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
  if (f.kind !== 'mission' && f.kind !== 'scene') err('kind', 'mission or scene');
  const { minPace, maxPace } = config.story.guide;
  if (!isNum(f.pace) || f.pace < minPace || f.pace > maxPace) err('pace', `${minPace} to ${maxPace} m/s (a walk is ${config.player.walkSpeed})`);
  if (f.path !== undefined && world.paths && !world.paths.has(f.path)) err('path', `no path "${f.path}"`);

  const line = (where: string, l: Line) => {
    if (!l?.who?.trim()) err(where, 'no name');
    if (!l?.text?.trim()) err(where, 'no text');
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
    });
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
