/**
 * Interactions: level triggers the player can use with the interact key.
 * Pure: no DOM, no Three.js.
 *
 * A trigger is interactable when its tags include `interact`. Other tags:
 *   goto:<markerId>   move the player to that marker (kind `arrival`) behind a fade
 *   prompt:<text>     the words shown while it is in reach (e.g. "Climb up")
 *   use:<instrument>  start using an instrument there (`firefinder`), no fade
 *
 * One is in reach when the eye is inside its volume and the view points at
 * it: within `maxAngleDeg` of its centre, or with the view ray passing within
 * `focusRadius` of the centre. The one nearest the middle of the view wins.
 */
import type { LevelTrigger, Vec3 } from '../world/levelTypes';

export interface Interactable {
  id: string;
  /** World centre (y already resolved against the ground). */
  center: Vec3;
  shape: 'sphere' | 'box';
  /** Sphere: [radius]. Box: full extents [x, y, z]. */
  size: number[];
  goto: string | null;
  prompt: string | null;
  /** An instrument the player starts using (`firefinder`), or null. */
  use: string | null;
}

export interface InteractTuning {
  maxAngleDeg: number;
  focusRadius: number;
}

/** Parse a trigger's tags; null if it is not interactable. */
export function parseInteractTags(tags: string[]): { goto: string | null; prompt: string | null; use: string | null } | null {
  if (!tags.includes('interact')) return null;
  let goto: string | null = null;
  let prompt: string | null = null;
  let use: string | null = null;
  for (const t of tags) {
    if (t.startsWith('goto:')) goto = t.slice(5) || null;
    else if (t.startsWith('prompt:')) prompt = t.slice(7) || null;
    else if (t.startsWith('use:')) use = t.slice(4) || null;
  }
  return { goto, prompt, use };
}

/** The level's interactable triggers. Trigger y is a height above the ground at its x, z. */
export function interactablesFrom(triggers: LevelTrigger[], groundAt: (x: number, z: number) => number): Interactable[] {
  const out: Interactable[] = [];
  for (const t of triggers) {
    const tags = parseInteractTags(t.tags);
    if (!tags) continue;
    const [x, y, z] = t.position;
    out.push({ id: t.id, center: [x, groundAt(x, z) + y, z], shape: t.shape, size: t.size, ...tags });
  }
  return out;
}

export function contains(it: Interactable, p: Vec3): boolean {
  const d = [p[0] - it.center[0], p[1] - it.center[1], p[2] - it.center[2]];
  if (it.shape === 'sphere') return Math.hypot(d[0], d[1], d[2]) <= it.size[0];
  return Math.abs(d[0]) <= it.size[0] / 2 && Math.abs(d[1]) <= it.size[1] / 2 && Math.abs(d[2]) <= it.size[2] / 2;
}

/** Angle (radians) between the unit view direction and the way to the centre; 0 when the view ray passes within `focusRadius` of it. */
export function viewAngle(it: Interactable, eye: Vec3, forward: Vec3, focusRadius: number): number {
  const d = [it.center[0] - eye[0], it.center[1] - eye[1], it.center[2] - eye[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 1e-6) return 0;
  const along = d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2];
  if (along > 0 && len * len - along * along <= focusRadius * focusRadius) return 0;
  return Math.acos(Math.max(-1, Math.min(1, along / len)));
}

/** The interactable in reach of an eye looking along `forward` (unit), or null. */
export function pickInteractable(list: Interactable[], eye: Vec3, forward: Vec3, tuning: InteractTuning): Interactable | null {
  const max = (tuning.maxAngleDeg * Math.PI) / 180;
  let best: Interactable | null = null;
  let bestAngle = Infinity;
  for (const it of list) {
    if (!contains(it, eye)) continue;
    const a = viewAngle(it, eye, forward, tuning.focusRadius);
    if (a <= max && a < bestAngle) {
      best = it;
      bestAngle = a;
    }
  }
  return best;
}

export interface FadeTimings {
  /** Seconds to fade to black, hold, and fade back. */
  fadeOut: number;
  hold: number;
  fadeIn: number;
}

export type FadePhase = 'idle' | 'out' | 'hold' | 'in';

/**
 * A fade out, hold, fade in. `update` reports `swap` once, on the step the
 * screen goes fully black (move the player then), and `done` once at the end.
 */
export class FadeTransition {
  phase: FadePhase = 'idle';
  private t = 0;

  constructor(private timings: FadeTimings) {}

  get busy(): boolean {
    return this.phase !== 'idle';
  }

  /** Start a fade; false if one is already running. */
  start(timings?: FadeTimings): boolean {
    if (this.busy) return false;
    if (timings) this.timings = timings;
    this.phase = 'out';
    this.t = 0;
    return true;
  }

  /** Advance; `alpha` is the black overlay's opacity, 0..1. */
  update(dt: number): { alpha: number; swap: boolean; done: boolean } {
    const { fadeOut, hold, fadeIn } = this.timings;
    let swap = false;
    let done = false;
    if (this.phase === 'idle') return { alpha: 0, swap, done };
    this.t += dt;
    if (this.phase === 'out' && this.t >= fadeOut) {
      this.t -= fadeOut;
      this.phase = 'hold';
      swap = true;
    }
    if (this.phase === 'hold' && this.t >= hold) {
      this.t -= hold;
      this.phase = 'in';
    }
    if (this.phase === 'in' && this.t >= fadeIn) {
      this.t = 0;
      this.phase = 'idle';
      done = true;
    }
    const alpha =
      this.phase === 'out' ? (fadeOut > 0 ? this.t / fadeOut : 1) : this.phase === 'hold' ? 1 : this.phase === 'in' ? (fadeIn > 0 ? 1 - this.t / fadeIn : 0) : 0;
    return { alpha: smooth(alpha), swap, done };
  }
}

const smooth = (x: number) => {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
};
