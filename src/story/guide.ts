/**
 * Guided movement through a scene's waypoints. Pure: no Three.js.
 *
 * `buildRoute` joins the waypoints into one route: a leg follows the scene's
 * path where both its ends are on it (within `snap` m), else it is a straight
 * line. Each waypoint has its place along the route (m).
 *
 * `Guide` leads the player along the route: it keeps track of how far along
 * they are, walks them toward a point at a pace (slowing to stop where it
 * must stop), holds them still, and aims the view down the route ahead,
 * turned toward the look cues it is given.
 */
import { config } from '../config';
import { PathTrack, type Vec2 } from './pathProgress';
import type { SceneContext } from './scene';

export interface Route {
  track: PathTrack;
  /** Each waypoint's place along the route (m). */
  at: number[];
}

/**
 * The route through `points` (the waypoints' x, z), following `path` where both ends of a leg are within `snap` m
 * of it. A waypoint a little off the path is eased into: the leg leaves and joins the path over `blend` m (at most
 * half the leg), rather than stepping straight across to it.
 */
export function buildRoute(points: Vec2[], path: PathTrack | null, snap: number, blend = config.story.guide.offPathBlend): Route {
  if (points.length === 0) return { track: new PathTrack([[0, 0], [0, 0.01]]), at: [] };
  const out: Vec2[] = [points[0]];
  const at = [0];
  let len = 0;
  const push = (p: Vec2) => {
    const q = out[out.length - 1];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < 1e-3) return;
    out.push(p);
    len += d;
  };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    const pa = path?.project(a[0], a[1]), pb = path?.project(b[0], b[1]);
    if (path && pa && pb && pa.d <= snap && pb.d <= snap && pb.s > pa.s + 0.5) {
      // The waypoints' offsets from the path, faded out leaving the first and in reaching the second.
      const qa = path.at(pa.s), qb = path.at(pb.s);
      const oa: Vec2 = [a[0] - qa.x, a[1] - qa.z], ob: Vec2 = [b[0] - qb.x, b[1] - qb.z];
      const span = pb.s - pa.s, e = Math.max(0.01, Math.min(blend, span / 2));
      const n = Math.max(1, Math.ceil(span));
      for (let k = 1; k <= n; k++) {
        const s = pa.s + (span * k) / n, q = path.at(s);
        const wa = 1 - smooth((s - pa.s) / e), wb = smooth((s - (pb.s - e)) / e);
        push([q.x + oa[0] * wa + ob[0] * wb, q.z + oa[1] * wa + ob[1] * wb]);
      }
    }
    push(b);
    at.push(len);
  }
  if (out.length < 2) out.push([out[0][0], out[0][1] + 0.01]);
  return { track: new PathTrack(out), at };
}

/**
 * The view turns toward `at` (absolute x, y, z) from `from` to `to` m along the route: in over the first `easeIn` m,
 * out over the last `easeOut` m.
 */
export interface LookCue {
  from: number;
  to: number;
  at: [number, number, number];
  easeIn: number;
  easeOut: number;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export class Guide {
  /** How far along the route the player is (m); it only goes forward. */
  s: number;

  constructor(
    private ctx: SceneContext,
    private route: Route,
    private cues: LookCue[],
    from: number,
  ) {
    this.s = from;
  }

  /**
   * Follow the player: the nearest point of the route a little either side of the last (a switchback is never
   * skipped), and not past `upTo` (where the walk must stop: a route that turns back on itself, indoors, is not
   * taken as walked).
   */
  follow(upTo = Infinity): void {
    const p = this.ctx.player();
    const w = config.story.guide.window;
    this.s = Math.max(this.s, this.route.track.projectBetween(p.x, p.z, this.s - w, Math.max(this.s, Math.min(this.s + w, upTo))).s);
  }

  /** Put the progress at `s` (after a cut). */
  jump(s: number): void {
    this.s = s;
  }

  /**
   * Lead the player toward `target` m along the route at `pace`, slowing so as to stop at `stop` m (at or past the
   * target), and aim the view. True once they are at the target.
   */
  walk(target: number, stop: number, pace: number): boolean {
    const g = config.story.guide;
    this.follow(stop);
    const left = stop - this.s;
    const speed = left <= g.arrive ? 0 : Math.max(g.creep, Math.min(pace, Math.sqrt(2 * g.decel * left)));
    const aim = this.route.track.at(Math.min(this.s + g.pursuit, Math.max(target, this.s)));
    const p = this.ctx.player();
    const dx = aim.x - p.x, dz = aim.z - p.z;
    const l = Math.hypot(dx, dz);
    this.ctx.walk(l > 1e-3 ? { x: dx / l, z: dz / l, speed } : { x: 0, z: 0, speed: 0 });
    this.ctx.look(this.view());
    return this.s >= target - g.arrive;
  }

  /** Hold the player still, the view aimed as here (where they are held: going no further along). */
  hold(): void {
    this.ctx.walk({ x: 0, z: 0, speed: 0 });
    this.ctx.look(this.view());
  }

  /** Where the view is aimed at progress `s`: down the route ahead (past its end, straight on), turned to the cues. */
  view(s = this.s): [number, number, number] {
    const g = config.story.guide, ctx = this.ctx, t = this.route.track;
    const here = t.at(s);
    const eye: [number, number, number] = [here.x, ctx.height(here.x, here.z) + g.eye, here.z];
    const ahead = s + g.ahead;
    let ax: number, az: number;
    if (ahead <= t.length) ({ x: ax, z: az } = t.at(ahead));
    else {
      const end = t.at(t.length);
      const over = ahead - t.length;
      ax = end.x + Math.sin(end.heading) * over;
      az = end.z + Math.cos(end.heading) * over;
    }
    let [yaw, pitch] = angles(eye, [ax, ctx.height(ax, az) + g.aheadHeight, az]);
    for (const c of this.cues) {
      const w = Math.min(smooth((s - c.from) / c.easeIn), smooth((c.to - s) / c.easeOut));
      if (w <= 0) continue;
      const [ty, tp] = angles(eye, c.at);
      // By angle, the shorter way round.
      yaw += Math.atan2(Math.sin(ty - yaw), Math.cos(ty - yaw)) * w;
      pitch += (tp - pitch) * w;
    }
    const c = Math.cos(pitch);
    return [eye[0] + Math.sin(yaw) * c * 20, eye[1] + Math.sin(pitch) * 20, eye[2] + Math.cos(yaw) * c * 20];
  }
}

/** Heading (radians, 0 = +Z) and elevation from `a` to `b`. */
function angles(a: [number, number, number], b: [number, number, number]): [number, number] {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  return [Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz))];
}
