/**
 * Plays a scene file (src/story/sceneFile.ts) through a SceneContext: the
 * player goes from waypoint to waypoint, as each one's type says, and each
 * waypoint starts its conversations. Pure: no Three.js.
 *
 * Arriving at a waypoint: the bounds become its own (a free waypoint's) or
 * the world's barrier, any hint goes, and its conversations "on arriving"
 * are queued behind anything still on the radio, the walk going on; or, if
 * the waypoint waits, the player is held there until the radio is quiet and
 * then they start. Until the next is reached, its other conversations play
 * when due and the radio is quiet. A walk leads the player on along the
 * route, a free waypoint lets them walk there (showing the way, if it
 * hints), a cut fades to the next as soon as the radio is quiet (walking on
 * meanwhile; reaching the next on foot, no fade is needed), and the end
 * completes the scene once the radio is quiet.
 */
import { config } from '../config';
import { Guide, buildRoute, type LookCue, type Route } from './guide';
import type { Vec2 } from './pathProgress';
import type { Conversation } from './radio';
import type { SceneContext, SceneDef, SceneRun, SceneStart } from './scene';
import { edgeDistance, sceneTalks, type SceneFile, type Talk, type Waypoint } from './sceneFile';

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

export class ScriptRun implements SceneRun {
  /** The waypoint the player is at (or going on from). */
  index: number;
  over = false;
  readonly route: Route;
  readonly guide: Guide;
  private convs = new Map<string, Conversation>();
  /** Seconds since arriving at the waypoint. */
  private since = 0;
  private said = new Set<Talk>();
  /** Seconds the player has been near the edge of the bounds. */
  private atEdge = 0;
  private hinted = false;
  private cutting = false;
  /** Arrived at a waypoint that waits while the radio talked: held, its conversations not started yet. */
  private held = false;

  constructor(
    private ctx: SceneContext,
    private file: SceneFile,
    start?: SceneStart,
  ) {
    for (const { talk: t } of sceneTalks(file)) this.convs.set(t.name, { id: t.name, lines: t.lines, choices: t.choices, many: t.many });
    const { route, cues } = sceneRoute(file, (id) => ctx.path(id), (x, z) => ctx.height(x, z));
    this.route = route;
    const k = Math.max(0, Math.min(file.waypoints.length - 1, start?.waypoint ?? 0));
    this.guide = new Guide(ctx, route, cues, route.at[k]);
    this.index = k;
    const here = file.waypoints[k];
    ctx.place(here.at[0], here.at[1], this.ahead(k));
    this.arrive(k);
  }

  private get wp(): Waypoint {
    return this.file.waypoints[this.index];
  }

  update(dt: number): void {
    if (this.over) return;
    const ctx = this.ctx, wp = this.wp, i = this.index;
    this.since += dt;
    if (this.held) {
      if (!ctx.radio.idle) return this.guide.hold();
      this.held = false;
      this.sayOnArrival();
    }
    this.timedTalk(dt);
    const quiet = ctx.radio.idle;
    switch (wp.type) {
      case 'walk': {
        if (this.guide.walk(this.route.at[i + 1], this.stopAt(i), this.file.pace)) this.arrive(i + 1);
        break;
      }
      case 'free': {
        const next = this.file.waypoints[i + 1];
        const p = ctx.player();
        if (wp.hint && !this.hinted && quiet && this.firstSaid()) {
          this.hinted = true;
          ctx.hint({ kind: 'walk', at: [next.at[0], 0, next.at[1]], route: this.route.track.slice(this.route.at[i], this.route.at[i + 1], 1) });
        }
        if (Math.hypot(p.x - next.at[0], p.z - next.at[1]) <= config.story.guide.reach) {
          this.guide.jump(this.route.at[i + 1]);
          this.arrive(i + 1);
        }
        break;
      }
      case 'cut': {
        const k = i + 1, to = this.file.waypoints[k].at;
        if (this.cutting || !quiet) {
          // Walk on while the radio talks (and through the fade). Reached on foot, the next needs no fade.
          if (this.guide.walk(this.route.at[k], this.stopAt(i), this.file.pace) && !this.cutting) this.arrive(k);
          break;
        }
        this.cutting = true;
        const started = ctx.cut(() => {
          this.cutting = false;
          ctx.place(to[0], to[1], this.ahead(k));
          this.guide.jump(this.route.at[k]);
          this.arrive(k);
        });
        if (!started) this.cutting = false;
        break;
      }
      case 'end':
        this.guide.hold();
        if (quiet) this.finish();
        break;
    }
  }

  private arrive(k: number): void {
    const ctx = this.ctx;
    this.index = k;
    this.since = 0;
    this.atEdge = 0;
    this.hinted = false;
    const wp = this.wp;
    ctx.hint(null);
    ctx.setBounds(wp.type === 'free' && wp.bounds ? wp.bounds : null);
    if (wp.type === 'free') {
      ctx.walk(null);
      ctx.look(null);
    }
    this.held = !!wp.wait && !ctx.radio.idle;
    if (!this.held) this.sayOnArrival();
  }

  /** The waypoint's conversations "on arriving": into the radio's queue. */
  private sayOnArrival(): void {
    for (const t of this.wp.talk ?? []) if (t.after === undefined && !t.edge) this.say(t);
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
      if (this.said.has(t)) continue;
      if (t.edge ? this.atEdge >= g.edgeTime : t.after !== undefined && this.since >= t.after) {
        this.say(t);
        return;
      }
    }
  }

  /** The waypoint's first conversation (not counting one at the edge) has been said, or it has none. */
  private firstSaid(): boolean {
    let first: Talk | null = null;
    for (const t of this.wp.talk ?? []) if (!t.edge && (!first || (t.after ?? 0) < (first.after ?? 0))) first = t;
    return !first || this.said.has(first);
  }

  private say(t: Talk): void {
    this.said.add(t);
    const c = this.convs.get(t.name);
    if (c) this.ctx.radio.enqueue(c);
  }

  /** Where a walk from waypoint `i` must be able to stop: the first waypoint on that is not walked through. */
  private stopAt(i: number): number {
    const wps = this.file.waypoints;
    let j = i + 1;
    // A cut is walked through too: it fades while the player is on the move.
    while (j < wps.length - 1 && (wps[j].type === 'walk' || wps[j].type === 'cut') && !wps[j].wait) j++;
    return this.route.at[j];
  }

  /** A point a little way along the route from waypoint `k` (to face on arriving there). */
  private ahead(k: number): Vec2 | undefined {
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
