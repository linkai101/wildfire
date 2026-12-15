/**
 * Plays a scene file (src/story/sceneFile.ts) through a SceneContext: the
 * player goes from waypoint to waypoint, as each one's type says, and each
 * waypoint starts its conversations. Pure: no Three.js.
 *
 * Beginning: the world is put as the scene has it by then (its setup, and
 * the changes of the waypoints before the one it starts at), at once.
 * Arriving at a waypoint: its world changes are made, the bounds become its
 * own (a free waypoint's) or the world's barrier, any hint goes, and its
 * conversations "on arriving" are queued behind anything still on the
 * radio, the walk going on; or, if the waypoint waits, the player is held
 * there until the radio is quiet and then they start. Until the next is
 * reached, its other conversations play when due and the radio is quiet. A
 * walk leads the player on along the route; a free waypoint lets them go on
 * themselves, by walking to the next or meeting its goal (showing the way,
 * if it hints); a cut fades to the next as soon as the radio is quiet
 * (walking on meanwhile if they were being walked; reaching the next on
 * foot, no fade is needed); and the end completes the scene once the radio
 * is quiet.
 *
 * A waypoint with pages shows them on arriving, the player held, and starts
 * its conversations once they are read; while pages show, nothing else goes
 * on (they count as the radio talking).
 */
import { config } from '../config';
import { azimuth, bearingDiff, formatBearing, onTarget } from '../lookout/bearings';
import { Guide, buildRoute, type LookCue, type Route } from './guide';
import type { Vec2 } from './pathProgress';
import type { SceneHint } from './hints';
import type { Choice, Conversation, Line } from './radio';
import type { SceneContext, SceneDef, SceneEvent, SceneRun, SceneStart } from './scene';
import { ACTOR_IDS, edgeDistance, type SceneFile, type Talk, type Waypoint, type WorldState } from './sceneFile';

const DEG = 180 / Math.PI;

/** The world as a scene has it, every setting given. */
export interface SceneWorld {
  preset: string | null;
  fire: string | null;
  engine: string | null;
  lock: string[];
  /** Every person (config.story.actors) and where they stand (null: not about). */
  actors: Record<string, string | null>;
}

/** The world on arriving at waypoint `k`, before its own changes: the setup (defaults for what it leaves out), then each change before it. */
export function worldBefore(file: SceneFile, k: number): SceneWorld {
  const w: SceneWorld = { preset: null, fire: null, engine: null, lock: [], actors: Object.fromEntries(ACTOR_IDS.map((id) => [id, null])) };
  const take = (s: WorldState | undefined) => {
    if (!s) return;
    if (s.preset !== undefined) w.preset = s.preset;
    if (s.fire !== undefined) w.fire = s.fire;
    if (s.engine !== undefined) w.engine = s.engine;
    if (s.lock !== undefined) w.lock = [...s.lock];
    if (s.actors !== undefined) w.actors = { ...w.actors, ...s.actors };
  };
  take(file.setup);
  for (let i = 0; i < Math.min(k, file.waypoints.length); i++) take(file.waypoints[i].set);
  return w;
}

/** The route through a scene's waypoints, and the look cues along it (heights resolved with `height`). */
export function sceneRoute(
  file: SceneFile,
  path: SceneContext['path'],
  height: (x: number, z: number) => number,
): { route: Route; cues: LookCue[] } {
  const g = config.story.guide;
  const wps = file.waypoints;
  const route = buildRoute(
    wps.map((w) => w.at),
    file.path ? path(file.path) : null,
    g.snap,
  );
  const cues: LookCue[] = [];
  // Each turn keeps to its own legs (at most lookEase m): it is all the way round on reaching its waypoint, and
  // turns back over the leg on, where the next waypoint's look turns in, so close waypoints do not blur together.
  const leg = (a: number, b: number) => Math.max(0.5, Math.min(g.lookEase, b - a));
  wps.forEach((w, i) => {
    if (!w.look) return;
    const [x, up, z] = w.look;
    const at = route.at[i], next = route.at[i + 1];
    const easeIn = i > 0 ? leg(route.at[i - 1], at) : g.lookEase;
    cues.push({ from: at - easeIn, to: next ?? Infinity, at: [x, height(x, z) + up, z], easeIn, easeOut: next === undefined ? g.lookEase : leg(at, next) });
  });
  return { route, cues };
}

/** `{reading}` in a line: the last fire finder reading taken on target in the scene. */
function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
}

export class ScriptRun implements SceneRun {
  /** The waypoint the player is at (or going on from). */
  index: number;
  over = false;
  readonly route: Route;
  readonly guide: Guide;
  /** Seconds since arriving at the waypoint. */
  private since = 0;
  private said = new Set<Talk>();
  /** Seconds the player has been near the edge of the bounds. */
  private atEdge = 0;
  private hinted = false;
  /** Where the player was put at a free waypoint whose look holds the view (null: not held). */
  private holding: Vec2 | null = null;
  private cutting = false;
  /** Arrived at a waypoint that waits while the radio talked: held, its conversations not started yet. */
  private held = false;
  /** The player is being walked (by a walk waypoint) rather than going about on their own (since a free one). */
  private led: boolean;
  /** Interactions used since arriving at the waypoint. */
  private used = new Set<string>();
  /** Seconds the player has kept looking at a look goal. */
  private looking = 0;
  /** A reading on the sight goal's place was taken. */
  private sighted = false;
  /** How many times a miss has been said (each plays again, under a new id). */
  private misses = 0;
  /** Filled into `{name}` in what is said. */
  private values: Record<string, string> = {};

  constructor(
    private ctx: SceneContext,
    private file: SceneFile,
    start?: SceneStart,
  ) {
    const { route, cues } = sceneRoute(file, (id) => ctx.path(id), (x, z) => ctx.height(x, z));
    this.route = route;
    const k = Math.max(0, Math.min(file.waypoints.length - 1, start?.waypoint ?? 0));
    this.guide = new Guide(ctx, route, cues, route.at[k]);
    this.index = k;
    const here = file.waypoints[k];
    const before = file.waypoints[k - 1];
    this.led = !(here.type === 'free' || (k > 0 && before.type === 'free' && here.type !== 'walk'));
    // At once; but going straight on from the scene before, its setup's blend brings the time of day in.
    ctx.setWorld({ ...worldBefore(file, k), blend: start?.here && k === 0 ? (file.setup?.blend ?? 0) : 0 });
    if (!start?.here) ctx.place(here.at[0], here.at[1], this.ahead(k), here.up);
    this.arrive(k, !start?.here);
  }

  private get wp(): Waypoint {
    return this.file.waypoints[this.index];
  }

  update(dt: number): void {
    if (this.over) return;
    const ctx = this.ctx, wp = this.wp, i = this.index;
    this.since += dt;
    if (this.held) {
      if (!ctx.radio.idle || !ctx.pages.idle) return this.guide.hold();
      this.held = false;
      this.sayOnArrival();
    }
    this.timedTalk(dt);
    const quiet = ctx.radio.idle && ctx.pages.idle;
    // Nothing more to come: quiet, or the last line up and waiting only for Space (what it asks can be done meanwhile).
    const settled = quiet || ctx.radio.lastLine;
    switch (wp.type) {
      case 'walk': {
        // Staying: held here until what was said on arriving is over.
        if (wp.stay && !quiet) {
          this.guide.hold();
          break;
        }
        if (this.guide.walk(this.route.at[i + 1], this.stopAt(i), this.file.pace)) this.arrive(i + 1);
        break;
      }
      case 'free': {
        if (this.holding) this.letGo(settled);
        if (wp.hint && !this.hinted && settled && this.firstSaid()) {
          this.hinted = true;
          ctx.hint(this.hintAt(i));
        }
        if (this.goalMet(dt, quiet, settled)) {
          // Done what was asked: its nudges still on the radio are stale (Hank's call to come in, as he is talked to).
          ctx.radio.cut((wp.talk ?? []).filter((t) => t.after !== undefined || t.edge).map((t) => t.name));
          this.guide.jump(this.route.at[i + 1]);
          this.arrive(i + 1);
        }
        break;
      }
      case 'cut': {
        const k = i + 1, to = this.file.waypoints[k];
        if (this.cutting || !quiet) {
          // Walk on while the radio talks (and through the fade), if being walked. Reached on foot, the next needs no fade.
          if (this.led && this.guide.walk(this.route.at[k], this.stopAt(i), this.file.pace) && !this.cutting) this.arrive(k);
          break;
        }
        this.cutting = true;
        const started = ctx.cut(() => {
          this.cutting = false;
          ctx.place(to.at[0], to.at[1], this.ahead(k), to.up);
          this.guide.jump(this.route.at[k]);
          this.arrive(k, true);
        });
        if (!started) this.cutting = false;
        break;
      }
      case 'end':
        if (this.led) this.guide.hold();
        if (quiet) this.finish();
        break;
    }
  }

  onEvent(e: SceneEvent): void {
    if (this.over) return;
    const g = this.wp.type === 'free' ? this.wp.goal : undefined;
    if (e.kind === 'use') this.used.add(e.trigger);
    if (e.kind !== 'reading' || !g || !('sight' in g) || this.sighted) return;
    const target = azimuth(e.x, e.z, g.sight[0], g.sight[1]);
    if (onTarget(e.bearing, target, g.within ?? config.story.finder.within)) {
      this.sighted = true;
      this.values.reading = formatBearing(e.bearing);
      return;
    }
    const miss = this.wp.talk?.find((t) => t.miss);
    if (miss) this.say(miss, `${miss.name}~${++this.misses}`);
  }

  /** The free waypoint's goal is met (or, with none, the player has walked to the next). */
  private goalMet(dt: number, quiet: boolean, settled: boolean): boolean {
    const ctx = this.ctx, wp = this.wp, g = wp.goal;
    const p = ctx.player();
    if (!g) {
      const next = this.file.waypoints[this.index + 1];
      const floor = ctx.height(next.at[0], next.at[1]) + (next.up ?? 0);
      return Math.hypot(p.x - next.at[0], p.z - next.at[1]) <= (wp.near ?? config.story.guide.reach) && Math.abs(p.y - floor) <= config.story.guide.reachHeight;
    }
    if ('use' in g) return this.used.has(g.use) || p.using === g.use;
    if ('sight' in g) return this.sighted;
    if ('wait' in g) return quiet && this.since >= g.wait;
    if ('drive' in g) {
      const e = ctx.engine();
      return p.driving && !!e && Math.hypot(e.x - g.drive[0], e.z - g.drive[1]) <= (g.within ?? config.story.goal.driveWithin);
    }
    if ('out' in g) return !ctx.fire(g.out)?.burning;
    // Look: once the asking is over (the radio quiet, or on its last line), the view kept on the point for
    // `lookHold` s: within `lookWithin` degrees of it across, `lookPitch` up or down (a column, a far ridge: anywhere on it).
    const c = config.story.goal;
    const [x, up, z] = g.look;
    const d = [x - p.eye[0], ctx.height(x, z) + up - p.eye[1], z - p.eye[2]];
    const f = p.forward;
    const across = Math.abs(bearingDiff(Math.atan2(d[0], -d[2]) * DEG, Math.atan2(f[0], -f[2]) * DEG));
    const pitch = Math.abs(Math.atan2(d[1], Math.hypot(d[0], d[2])) - Math.atan2(f[1], Math.hypot(f[0], f[2]))) * DEG;
    const on = settled && across <= c.lookWithin && pitch <= c.lookPitch;
    this.looking = on ? this.looking + dt : 0;
    return this.looking >= c.lookHold;
  }

  /**
   * Let go of the view held on a free waypoint's look: after `story.view.holdMin` s, once its first conversation is
   * over or on its last line (what it asks can be done), or as soon as the player walks `holdRelease` m away.
   */
  private letGo(settled: boolean): void {
    const v = config.story.view, p = this.ctx.player();
    const moved = Math.hypot(p.x - this.holding![0], p.z - this.holding![1]) > v.holdRelease;
    if (!moved && (this.since < v.holdMin || !settled || !this.firstSaid())) return;
    this.holding = null;
    this.ctx.look(null);
  }

  /** A look cue's point in the world: [x, height above the ground, z] to [x, y, z]. */
  private lookPoint([x, up, z]: [number, number, number]): [number, number, number] {
    return [x, this.ctx.height(x, z) + up, z];
  }

  /** The hint a free waypoint shows: the way to the next, or to what its goal is about. */
  private hintAt(i: number): SceneHint | null {
    const ctx = this.ctx, wp = this.file.waypoints[i], g = wp.goal, next = this.file.waypoints[i + 1];
    if (g && 'use' in g) {
      const t = ctx.trigger(g.use);
      if (!t) return null;
      // Outdoors, at the foot of something: a beacon, seen from afar. Up on a deck or indoors: a glow at it.
      if (t.y >= config.story.hint.spot.ground) return { kind: 'spot', at: [t.x, t.y, t.z] };
      // Motes from here to it, which show against the ground where the beacon is lost against a bright sky.
      return { kind: 'walk', at: [t.x, 0, t.z], route: [wp.at, [t.x, t.z]], routeUp: wp.up };
    }
    if (g && 'look' in g) return { kind: 'look', at: g.look };
    if (g && 'sight' in g) return { kind: 'look', at: [g.sight[0], config.story.finder.hintUp, g.sight[1]] };
    if (g && 'drive' in g) {
      const p = ctx.player();
      return { kind: 'walk', at: [g.drive[0], 0, g.drive[1]], route: [[p.x, p.z], g.drive] };
    }
    if (g && 'out' in g) {
      const f = ctx.fire(g.out);
      return f ? { kind: 'look', at: [f.x, 1, f.z] } : null;
    }
    if (g) return null;
    // Up on a deck or indoors the way is short: a small glow where to go, not a beacon.
    if (next.up) return { kind: 'spot', at: [next.at[0], next.up + config.story.hint.spot.height, next.at[1]] };
    return { kind: 'walk', at: [next.at[0], 0, next.at[1]], route: this.route.track.slice(this.route.at[i], this.route.at[i + 1], 1), routeUp: wp.up };
  }

  /** Arrive at waypoint `k`; `placed`: the player was put there (the start, a cut), not walked or led in. */
  private arrive(k: number, placed = false): void {
    const ctx = this.ctx;
    this.index = k;
    this.since = 0;
    this.atEdge = 0;
    this.hinted = false;
    this.used.clear();
    this.looking = 0;
    this.sighted = false;
    const wp = this.wp;
    if (wp.type === 'walk') this.led = true;
    if (wp.set) ctx.setWorld(wp.set);
    ctx.hint(null);
    ctx.setBounds(wp.type === 'free' && wp.bounds ? wp.bounds : null);
    if (wp.type === 'free') {
      this.led = false;
      ctx.walk(null);
      // Put at a free waypoint with a look, the view is turned to it and held there (softly) a while; walked
      // in, it is the player's own.
      this.holding = placed && wp.look ? [ctx.player().x, ctx.player().z] : null;
      ctx.look(this.holding ? this.lookPoint(wp.look!) : null);
    }
    if (wp.pages?.length) ctx.pages.start(wp.pages);
    this.held = (!!wp.wait && !ctx.radio.idle) || !ctx.pages.idle;
    if (!this.held) this.sayOnArrival();
  }

  /** The waypoint's conversations "on arriving": into the radio's queue. */
  private sayOnArrival(): void {
    for (const t of this.wp.talk ?? []) if (t.after === undefined && !t.edge && !t.miss) this.say(t);
  }

  /** The waypoint's conversations that are due: "after" ones once the time has come, the edge one once the player keeps at the edge. */
  private timedTalk(dt: number): void {
    const ctx = this.ctx, wp = this.wp, g = config.story.guide;
    const p = ctx.player();
    const next = this.file.waypoints[this.index + 1];
    const near = !!wp.bounds && edgeDistance(wp.bounds, p.x, p.z) < g.edgeWarn && (!next || Math.hypot(p.x - next.at[0], p.z - next.at[1]) > g.edgeClear);
    this.atEdge = near ? this.atEdge + dt : 0;
    if (!ctx.radio.idle) return;
    for (const t of wp.talk ?? []) {
      if (this.said.has(t) || t.miss) continue;
      if (t.edge ? this.atEdge >= g.edgeTime : t.after !== undefined && this.since >= t.after) {
        this.say(t);
        return;
      }
    }
  }

  /** The waypoint's first conversation (not counting one at the edge or on a miss) has been said, or it has none. */
  private firstSaid(): boolean {
    let first: Talk | null = null;
    for (const t of this.wp.talk ?? []) if (!t.edge && !t.miss && (!first || (t.after ?? 0) < (first.after ?? 0))) first = t;
    return !first || this.said.has(first);
  }

  /** Queue a conversation (under `id`, by default its name), with `{values}` filled in. */
  private say(t: Talk, id = t.name): void {
    this.said.add(t);
    const v = this.values;
    const line = (l: Line): Line => ({ ...l, text: fill(l.text, v) });
    const choice = (c: Choice): Choice => ({ ...c, text: fill(c.text, v), reply: c.reply.map(line) });
    const conv: Conversation = { id, lines: t.lines.map(line), choices: t.choices?.map(choice), many: t.many, inPerson: t.inPerson };
    this.ctx.radio.enqueue(conv);
  }

  /** Where a walk from waypoint `i` must be able to stop: the first waypoint on that is not walked through (one that waits, or stays to talk). */
  private stopAt(i: number): number {
    const wps = this.file.waypoints;
    let j = i + 1;
    // A cut is walked through too: it fades while the player is on the move.
    while (j < wps.length - 1 && (wps[j].type === 'walk' || wps[j].type === 'cut') && !wps[j].wait && !(wps[j].stay && wps[j].talk?.length)) j++;
    return this.route.at[j];
  }

  /** The way to face on arriving at waypoint `k`: toward its look, else a little way along the route. */
  private ahead(k: number): Vec2 | undefined {
    const look = this.file.waypoints[k].look;
    if (look) return [look[0], look[2]];
    if (k + 1 >= this.file.waypoints.length) {
      const t = this.route.track, end = t.at(t.length);
      return [end.x + Math.sin(end.heading), end.z + Math.cos(end.heading)];
    }
    const q = this.route.track.at(this.route.at[k] + 2);
    return [q.x, q.z];
  }

  private finish(): void {
    this.over = true;
    this.ctx.walk(null);
    this.ctx.look(null);
    this.ctx.setBounds(null);
    // Play goes on as free roam: every interaction works again (the time of day and the fire stay as they are).
    if (worldBefore(this.file, this.file.waypoints.length).lock.length) this.ctx.setWorld({ lock: [] });
    this.ctx.complete();
  }
}

/** A scene definition that plays a scene file. */
export function sceneFromFile(file: SceneFile): SceneDef {
  return {
    id: file.id,
    title: file.title,
    kind: file.kind,
    file,
    create: (ctx, start) => new ScriptRun(ctx, file, start),
  };
}
