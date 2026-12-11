/**
 * Catching a key let go of whose keyup never came (the page lost the event:
 * a gesture or menu took the mouse, the window juggled focus). While a key
 * is held, the system sends it again and again (keydown with repeat set),
 * always for the key pressed last. So once the newest key has started
 * repeating, a pause in its repeats much longer than their spacing means it
 * was let go of. Keys pressed before it repeat no more and cannot be
 * checked. Pure: no DOM.
 */
export interface RepeatTuning {
  /** Let go of after this many repeat spacings without one. */
  lost: number;
  /** Never sooner than this (s). */
  min: number;
  /** Until the spacing is known (one repeat seen), let go of after this long (s). */
  first: number;
}

export class RepeatWatch {
  private code: string | null = null;
  private last = 0;
  /** Seconds between its repeats; 0 until two have come. */
  private gap = 0;
  private repeating = false;

  constructor(private tune: RepeatTuning) {}

  /** A keydown at `t` s. */
  down(code: string, repeat: boolean, t: number): void {
    if (!repeat || code !== this.code) {
      this.code = code;
      this.repeating = repeat;
      this.gap = 0;
    } else {
      if (this.repeating) this.gap = t - this.last;
      this.repeating = true;
    }
    this.last = t;
  }

  up(code: string): void {
    if (code === this.code) this.code = null;
  }

  /** The newest key, if it has stopped repeating at `t` s (it is forgotten then); else null. */
  lost(t: number): string | null {
    if (!this.code || !this.repeating) return null;
    const limit = this.gap > 0 ? Math.max(this.tune.min, this.gap * this.tune.lost) : this.tune.first;
    if (t - this.last <= limit) return null;
    const c = this.code;
    this.code = null;
    return c;
  }
}
