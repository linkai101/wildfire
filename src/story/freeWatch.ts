/**
 * When to show the "you can move" hint (src/ui/FreeHint.ts): each time the
 * player gets their legs and eyes back after the game held them (the start of
 * a scene, a guided walk or a wait, pages, a fade) for at least `after` s,
 * the hint comes `delay` s later and stays `hold` s, or until the player has
 * been walking `walked` s. Held again, it goes at once. Pure: no Three.js.
 */
export interface FreeWatchConfig {
  after: number;
  delay: number;
  hold: number;
  walked: number;
}

export class FreeWatch {
  /** Seconds held so far. */
  private held = 0;
  /** Seconds since being let go, waiting to show (-1: not waiting). */
  private wait = -1;
  /** Seconds the hint has shown (-1: not showing). */
  private shown = -1;
  private walking = 0;

  constructor(private c: FreeWatchConfig) {}

  /** Step: `held`, the game holds the player; `moving`, they are walking. Returns whether the hint shows. */
  update(dt: number, held: boolean, moving: boolean): boolean {
    if (held) {
      this.held += dt;
      this.wait = this.shown = -1;
      return false;
    }
    if (this.held >= this.c.after) this.wait = 0;
    this.held = 0;
    if (this.wait >= 0) {
      this.wait += dt;
      if (this.wait >= this.c.delay) {
        this.wait = -1;
        this.shown = this.walking = 0;
      }
    }
    if (this.shown < 0) return false;
    this.shown += dt;
    if (moving) this.walking += dt;
    if (this.shown >= this.c.hold || this.walking >= this.c.walked) this.shown = -1;
    return this.shown >= 0;
  }
}
