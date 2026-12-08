/**
 * How a hose line lies on the ground as the player walks it out: a path of
 * points from where it leaves the engine. Pure: no Three.js.
 *
 *   - Walking lays hose: a point every `spacing` m of the walked path.
 *   - Walking back over the line takes the slack back (within `pickUp` m of
 *     an earlier point, the hose after it is gathered up), so loops vanish.
 *   - When the line runs out, it is first pulled taut (bends straighten,
 *     as a dragged hose does), and then the player can go no further:
 *     `follow` returns the nearest allowed position.
 */
export type P2 = [number, number];

export interface HoseLayTuning {
  /** Hose available (m). */
  length: number;
  spacing: number;
  pickUp: number;
}

const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class HoseLay {
  /** From the start (fixed, at the engine) to the last laid point. */
  readonly points: P2[];

  constructor(
    start: P2,
    private t: HoseLayTuning,
  ) {
    this.points = [[start[0], start[1]]];
  }

  /** Length of the laid path (start to the last point). */
  get laid(): number {
    let l = 0;
    for (let i = 1; i < this.points.length; i++) l += dist(this.points[i - 1], this.points[i]);
    return l;
  }

  /** Hose in use with its end at `p`. */
  usedTo(p: P2): number {
    return this.laid + dist(this.points[this.points.length - 1], p);
  }

  /** The player (hose end) is at (x, z): update the lay, and return where the end may be (clamped when the hose runs out). */
  follow(x: number, z: number): P2 {
    const p: P2 = [x, z];
    const pts = this.points;
    // Take slack back: the earliest laid point (not the last) the end is back over.
    for (let i = 1; i < pts.length - 1; i++) {
      if (dist(pts[i], p) < this.t.pickUp) {
        pts.length = i + 1;
        break;
      }
    }
    // Out of hose: straighten the worst bend first, as dragging it would.
    while (this.usedTo(p) > this.t.length && pts.length > 1) {
      let best = -1;
      let gain = 1e-6;
      for (let i = 1; i < pts.length; i++) {
        const next = i + 1 < pts.length ? pts[i + 1] : p;
        const g = dist(pts[i - 1], pts[i]) + dist(pts[i], next) - dist(pts[i - 1], next);
        if (g > gain) {
          gain = g;
          best = i;
        }
      }
      if (best < 0) break;
      pts.splice(best, 1);
    }
    const q = this.clamp(p);
    // Lay hose up to where the end actually is.
    if (dist(pts[pts.length - 1], q) >= this.t.spacing) pts.push([q[0], q[1]]);
    return q;
  }

  /** Taut and still too far: hold the end at the hose's reach along its last stretch. */
  private clamp(p: P2): P2 {
    if (this.usedTo(p) <= this.t.length) return p;
    const last = this.points[this.points.length - 1];
    const reach = Math.max(0, this.t.length - this.laid);
    const d = dist(last, p);
    if (d < 1e-9) return [last[0], last[1]];
    return [last[0] + ((p[0] - last[0]) / d) * reach, last[1] + ((p[1] - last[1]) / d) * reach];
  }
}
