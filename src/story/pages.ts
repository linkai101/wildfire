/**
 * Pages: words alone on a field of colour, one page at a time, the world out
 * of sight (a prologue, a time skip). Pure: no DOM, no Three.js; the
 * director shows the reader's view (src/ui/PageScreen.ts) and hands it the
 * keys.
 *
 * A page can be continued past once it has had time to be read. A page with
 * choices waits for one (the up and down arrows pick it, Space takes it, once they
 * have shown a moment); a choice can bring its own pages (`then`), read next,
 * on the same colour. A page's colour carries on to the pages after it until
 * one gives another. A page with choices has a name: the answer is kept
 * under it (the scene's flag `<scene>.<name>`).
 */
import { wrapIndex } from './radio';

export interface PageChoice {
  /** What the player picks. */
  text: string;
  /** Pages that follow from it, read before the rest (on the page's colour). */
  then?: string[];
}

export interface Page {
  text: string;
  /** The field behind the words (a CSS colour, "#2b2233"); none: the colour before it (or the screen's own). */
  color?: string;
  /** Up to three answers. */
  choices?: PageChoice[];
  /** A page with choices: the name its answer is kept under. */
  name?: string;
}

export interface PageOptions {
  /** Reading time before Space goes on: base + per character, at most max (s). */
  readBase: number;
  readPerChar: number;
  readMax: number;
  /** Seconds the choices show before one can be taken (no answer by a stray key). */
  choiceDelay: number;
}

/** What the screen shows now. */
export interface PageView {
  text: string;
  /** The field's colour (null: the screen's own). */
  color: string | null;
  /** The answers, or null (a page to read and go on from). */
  choices: string[] | null;
  /** The answer picked (the up and down arrows), taken with Space. */
  highlight: number;
  /** It can be gone on from (read, or the choices shown long enough). */
  ready: boolean;
  /** Counts up page by page (the screen fades between pages as it changes). */
  index: number;
}

interface Entry {
  text: string;
  color: string | null;
  choices: PageChoice[] | null;
  name: string | null;
}

export class PageReader {
  private entries: Entry[] = [];
  private at = 0;
  private t = 0;
  private picked = 0;
  private count = 0;
  /** Called when a page's choice is taken (its name, the choice's index). */
  onChoice: (name: string, choice: number) => void = () => {};

  constructor(private opts: PageOptions) {}

  /** Show these pages from the first (replacing any showing). */
  start(pages: Page[]): void {
    let color: string | null = null;
    this.entries = pages.map((p) => {
      color = p.color ?? color;
      return { text: p.text, color, choices: p.choices?.length ? p.choices : null, name: p.name ?? null };
    });
    this.at = 0;
    this.t = 0;
    this.picked = 0;
    this.count++;
  }

  /** No page showing. */
  get idle(): boolean {
    return this.at >= this.entries.length;
  }

  get view(): PageView | null {
    const e = this.entries[this.at];
    if (!e) return null;
    const ready = e.choices ? this.t >= this.opts.choiceDelay : this.t >= this.readTime(e.text);
    return { text: e.text, color: e.color, choices: e.choices?.map((c) => c.text) ?? null, highlight: this.picked, ready, index: this.count };
  }

  update(dt: number): void {
    if (!this.idle) this.t += dt;
  }

  /** Go on from a page read (not one with choices). False if it cannot be gone on from now. */
  advance(): boolean {
    const v = this.view;
    if (!v || v.choices || !v.ready) return false;
    this.next();
    return true;
  }

  /** Move the pick `by` answers down (up when negative), round past either end. False if no choices show. */
  step(by: number): boolean {
    const e = this.entries[this.at];
    if (!e?.choices) return false;
    this.picked = wrapIndex(this.picked + by, e.choices.length);
    return true;
  }

  /** Take the answer picked. */
  chooseHighlighted(): boolean {
    return this.choose(this.picked);
  }

  /** Take answer `i`: its pages come next. False if no choices wait, `i` is out of range, or they have not shown long enough. */
  choose(i: number): boolean {
    const e = this.entries[this.at];
    const v = this.view;
    if (!e?.choices || !v?.ready || i < 0 || i >= e.choices.length) return false;
    const then = (e.choices[i].then ?? []).map((text): Entry => ({ text, color: e.color, choices: null, name: null }));
    this.entries.splice(this.at + 1, 0, ...then);
    if (e.name) this.onChoice(e.name, i);
    this.next();
    return true;
  }

  /** Stop at once: no page shows. */
  clear(): void {
    this.entries = [];
    this.at = 0;
  }

  private next(): void {
    this.at++;
    this.t = 0;
    this.picked = 0;
    this.count++;
  }

  private readTime(text: string): number {
    const o = this.opts;
    return Math.min(o.readMax, o.readBase + o.readPerChar * text.length);
  }
}
