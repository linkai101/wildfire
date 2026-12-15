/**
 * The scene editor's model, pure (no DOM, no Three.js): adding, removing and
 * retyping waypoints so the scene stays well formed; names for new
 * conversations; undo history; a new scene; and the view the player has at
 * a waypoint.
 */
import { config } from '../config';
import { Guide } from '../story/guide';
import type { PathTrack, Vec2 } from '../story/pathProgress';
import type { SceneContext } from '../story/scene';
import { sceneTalks, type SceneFile, type Waypoint, type WaypointType } from '../story/sceneFile';
import { sceneRoute } from '../story/sceneScript';

/** How the player gets to a new waypoint: the type the waypoint before it takes. */
export type Reach = Exclude<WaypointType, 'end'>;

/**
 * Put a waypoint at `at` after waypoint `after` (-1 or past the end: last), reached by `reach` (the waypoint before
 * it takes that type). It goes on to the next as the one before it did; added last, it is the end. Its index.
 */
export function insertWaypoint(f: SceneFile, after: number, at: Vec2, reach: Reach = 'walk'): number {
  const wps = f.waypoints;
  const k = after < 0 || after >= wps.length ? wps.length : after + 1;
  if (!wps.length) {
    wps.push({ at, type: 'end' });
    return 0;
  }
  const prev = wps[k - 1];
  const type = k === wps.length ? 'end' : prev.type;
  wps.splice(k, 0, { at, type });
  settleEnd(f);
  setType(prev, reach);
  return k;
}

/** Take waypoint `i` out (never the last one left); the last becomes the end. */
export function removeWaypoint(f: SceneFile, i: number): void {
  const wps = f.waypoints;
  if (wps.length <= 1 || i < 0 || i >= wps.length) return;
  const [gone] = wps.splice(i, 1);
  // The end taken out: what follows the scene goes to the new end.
  if (gone.next) wps[wps.length - 1].next = gone.next;
  settleEnd(f);
}

/** Move waypoint `from` to be at index `to`; the last is the end again (an end moved up walks on). */
export function moveWaypoint(f: SceneFile, from: number, to: number): void {
  const wps = f.waypoints;
  if (from === to || from < 0 || from >= wps.length || to < 0 || to >= wps.length) return;
  const [w] = wps.splice(from, 1);
  wps.splice(to, 0, w);
  settleEnd(f);
}

/** The last waypoint is the end, and only it; what follows the scene (`next`) goes with the end. */
function settleEnd(f: SceneFile): void {
  const wps = f.waypoints;
  const next = wps.find((w) => w.next)?.next;
  for (const w of wps) delete w.next;
  if (next) wps[wps.length - 1].next = next;
  wps.forEach((w, i) => {
    if (i < wps.length - 1 && w.type === 'end') setType(w, 'walk');
  });
  setType(wps[wps.length - 1], 'end');
}

/** Change a waypoint's type, dropping what only a free waypoint has (its bounds, hint, and talk at the edge). */
export function setType(w: Waypoint, type: WaypointType): void {
  w.type = type;
  // Only a walk stays while it talks.
  if (type !== 'walk') delete w.stay;
  if (type === 'free') return;
  delete w.bounds;
  delete w.hint;
  for (const t of w.talk ?? []) delete t.edge;
}

/** A square of bounds `size` m across around (x, z). */
export function squareAround([x, z]: Vec2, size: number): Vec2[] {
  const r = size / 2;
  return [
    [x - r, z - r],
    [x + r, z - r],
    [x + r, z + r],
    [x - r, z + r],
  ];
}

/** A conversation name not yet used in the scene: `base`, else base2, base3... */
export function freeTalkName(f: SceneFile, base = 'talk'): string {
  return freeName(base, sceneTalks(f).map((t) => t.talk.name));
}

/** The name a new line starts with: the first name to say a line in the scene, else Hank. */
export function lineName(f: SceneFile): string {
  for (const { talk: c } of sceneTalks(f)) if (c.lines[0]?.who) return c.lines[0].who;
  return 'Hank';
}

/** The name a new answer starts with: the name on the scene's answers, else Dani. */
export function answerName(f: SceneFile): string {
  for (const { talk: c } of sceneTalks(f)) if (c.choices?.[0]?.who) return c.choices[0].who;
  return 'Dani';
}

/** A name not in `taken`: `base`, else base2, base3... */
export function freeName(base: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  if (!t.has(base)) return base;
  for (let i = 2; ; i++) if (!t.has(`${base}${i}`)) return `${base}${i}`;
}

/** A blank scene: a free start at `at` and an end a little way on, along `path` if it is given. */
export function newScene(id: string, title: string, at: Vec2, path?: string): SceneFile {
  return {
    id,
    title,
    kind: 'scene',
    ...(path ? { path } : {}),
    pace: 1.6,
    waypoints: [
      { at, type: 'free' },
      { at: [at[0], at[1] + 10], type: 'end' },
    ],
  };
}

/** Undo history: snapshots of the scene (as JSON text), at most `limit`. */
export class History {
  private past: string[] = [];
  private future: string[] = [];

  constructor(
    private current: string,
    private limit = 200,
  ) {}

  /** A change was made: `next` is the scene now. False if nothing changed. */
  push(next: string): boolean {
    if (next === this.current) return false;
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.current = next;
    return true;
  }

  undo(): string | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(this.current);
    this.current = prev;
    return prev;
  }

  redo(): string | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(this.current);
    this.current = next;
    return next;
  }

  /** The scene as last pushed (or undone to). */
  get now(): string {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }
}

/**
 * What the player sees standing at waypoint `k`, as the scene would aim the view: the eye, and the point it looks
 * at (down the route on, turned to the look cues). `path` resolves the scene's path.
 */
export function waypointView(
  f: SceneFile,
  k: number,
  path: (id: string) => PathTrack | null,
  height: (x: number, z: number) => number,
): { eye: [number, number, number]; at: [number, number, number] } {
  const { route, cues } = sceneRoute(f, path, height);
  const s = route.at[k] ?? 0;
  const ctx = { height } as unknown as SceneContext;
  const at = new Guide(ctx, route, cues, s).view(s);
  const w = f.waypoints[k];
  const [x, z] = w.at;
  return { eye: [x, height(x, z) + (w.up ?? 0) + config.story.guide.eye, z], at };
}
