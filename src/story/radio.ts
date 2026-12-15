/**
 * The radio: conversations queued by a scene and shown one line at a time.
 * Pure: no DOM, no Three.js.
 *
 * A conversation is a few lines, then (optionally) choices the player answers
 * (it can open with the choices, no lines before them). Usually one answer is
 * taken; with `many`, one is taken, then the choices come back after each
 * reply, less the ones asked, with "Continue" to go on, until it is taken or
 * none are left.
 * Lines come with natural spacing: a short pause before each, and a line's own
 * `pause` (a beat, a long silence) on top of it. A line can be continued past
 * once it has had time to be read.
 * At choices the player answers with one (once they have shown a moment); the
 * answer goes out over the radio by itself, then the reply comes back.
 *
 * Each conversation plays once (enqueueing it again does nothing), and one
 * waits for the one before it to finish, after a gap of radio silence.
 */

export interface Line {
  /** The name shown with the line. */
  who: string;
  /** What is said. Stage directions go in parentheses, shown in italics: "(laughs) Fair." */
  text: string;
  /** Seconds of silence before it, on top of the usual gap (a beat is about 1, a long one about 2). */
  pause?: number;
}

export interface Choice {
  /** The name shown with the answer (the player's). */
  who: string;
  /** What the player says. */
  text: string;
  /** What comes back. */
  reply: Line[];
}

export interface Conversation {
  id: string;
  lines: Line[];
  choices?: Choice[];
  /** Ask at least one of the choices, then as many more as the player likes ("Continue" goes on). */
  many?: boolean;
  /** Said face to face, not over the radio. */
  inPerson?: boolean;
}

/** What the radio shows now. */
export type RadioView =
  | {
      kind: 'line';
      conversation: string;
      line: Line;
      /** It can be continued past (it has had its reading time). */
      ready: boolean;
      /** The player's own answer, going out: it goes on by itself. */
      auto: boolean;
      /** Said face to face (no radio). */
      inPerson: boolean;
    }
  | {
      kind: 'choices';
      conversation: string;
      /** The line being answered (none when the conversation opens with the choices, or asks again). */
      line: Line | null;
      options: string[];
      /** The option picked (the up and down arrows), sent with Space; the first to begin with. */
      highlight: number;
      /** An answer can be given (the choices have shown `choiceDelay` s). */
      ready: boolean;
      /** Said face to face (no radio). */
      inPerson: boolean;
    };

/** What the radio is doing (for the radio icon): nothing, a pause, a line coming in, an answer being picked, one going out. */
export type RadioActivity = 'idle' | 'pause' | 'receiving' | 'choosing' | 'sending';

export interface RadioOptions {
  /** Seconds of silence before a conversation (after the one before it ends). */
  gap: number;
  /** Seconds of silence before each line after the first. */
  lineGap: number;
  /** Reading time before a line can be continued: base + per character, at most max (s). */
  readBase: number;
  readPerChar: number;
  readMax: number;
  /** How long the player's answer takes to send: base + per character (s). */
  talkBase: number;
  talkPerChar: number;
  /** Seconds the choices show before one can be taken (no answer by a stray key). */
  choiceDelay: number;
  /** The last option of `many` choices once one is asked, which goes on without asking more. */
  done?: string;
}

type Phase = 'wait' | 'line' | 'choices' | 'send';
interface Playing {
  conv: Conversation;
  lines: Line[];
  index: number;
  phase: Phase;
  /** Seconds left in a wait or a send; seconds shown in a line or choices. */
  t: number;
  /** Playing a reply (not the opening lines). */
  replying: boolean;
  /** The choices not taken yet (indices into the conversation's). */
  left: number[];
  /** The wait ends in the choices, not a line. */
  ask: boolean;
  /** The option highlighted at the choices. */
  highlight: number;
  /** The choice taken last. */
  chosen: number | null;
  /** The line as shown (its leading beat taken off); null with choices on their own. */
  shown: Line | null;
}

export class RadioQueue {
  private queue: Conversation[] = [];
  private playing: Playing | null = null;
  private wait = 0;
  private played = new Set<string>();
  private finished = new Set<string>();
  /** Answers given: conversation id -> choice index. */
  readonly answers = new Map<string, number>();
  /** Called when a conversation ends (with the choice taken, or null). */
  onDone: (id: string, choice: number | null) => void = () => {};

  constructor(private opts: RadioOptions) {}

  /** Queue a conversation. False if it has played (or is queued) already. */
  enqueue(conv: Conversation): boolean {
    if (this.played.has(conv.id)) return false;
    this.played.add(conv.id);
    this.queue.push(conv);
    if (!this.playing && this.queue.length === 1) this.wait = Math.max(this.wait, this.opts.gap);
    return true;
  }

  /** Keep quiet for at least `seconds` before the next conversation starts (not cutting into one playing). */
  hold(seconds: number): void {
    this.wait = Math.max(this.wait, seconds);
  }

  /** Has this conversation been queued (it plays once)? */
  has(id: string): boolean {
    return this.played.has(id);
  }

  /** Has this conversation played to its end? */
  isDone(id: string): boolean {
    return this.finished.has(id);
  }

  /** Nothing showing and nothing waiting. */
  get idle(): boolean {
    return !this.playing && this.queue.length === 0;
  }

  /** The last line to be said is showing, waiting only for Space: nothing queued, and no choices or lines after it. */
  get lastLine(): boolean {
    const p = this.playing;
    if (!p || p.phase !== 'line' || this.queue.length || p.index !== p.lines.length - 1) return false;
    return p.replying ? !(p.conv.many && p.left.length > 0) : !p.conv.choices?.length;
  }

  /** Waiting for an answer. */
  get choosing(): boolean {
    return this.playing?.phase === 'choices';
  }

  get activity(): RadioActivity {
    const p = this.playing;
    if (!p) return this.queue.length ? 'pause' : 'idle';
    return p.phase === 'wait' ? 'pause' : p.phase === 'choices' ? 'choosing' : p.phase === 'send' ? 'sending' : 'receiving';
  }

  get view(): RadioView | null {
    const p = this.playing;
    if (!p || p.phase === 'wait') return null;
    const id = p.conv.id, inPerson = !!p.conv.inPerson;
    if (p.phase === 'choices') return { kind: 'choices', conversation: id, line: p.shown, options: this.options(p), highlight: p.highlight, ready: p.t >= this.opts.choiceDelay, inPerson };
    const line = p.shown!;
    if (p.phase === 'send') return { kind: 'line', conversation: id, line, ready: false, auto: true, inPerson };
    return { kind: 'line', conversation: id, line, ready: p.t >= this.readTime(line.text), auto: false, inPerson };
  }

  /** The options shown: the choices left, and with `many`, once one has been asked, going on. */
  private options(p: Playing): string[] {
    const texts = p.left.map((i) => p.conv.choices![i].text);
    return p.conv.many && p.chosen !== null ? [...texts, this.opts.done ?? '(Continue)'] : texts;
  }

  /** Time passes: pauses run out, lines become ready, answers go out. */
  update(dt: number): void {
    const p = this.playing;
    if (!p) {
      if (this.queue.length === 0) return;
      this.wait -= dt;
      if (this.wait > 0) return;
      const conv = this.queue.shift()!;
      this.playing = { conv, lines: conv.lines, index: -1, phase: 'wait', t: 0, replying: false, left: (conv.choices ?? []).map((_, i) => i), ask: false, highlight: 0, chosen: null, shown: null };
      this.next(true);
      return;
    }
    if (p.phase === 'line' || p.phase === 'choices') {
      p.t += dt;
      return;
    }
    p.t -= dt;
    if (p.t > 0) return;
    if (p.phase === 'wait') this.show();
    else this.reply();
  }

  /** The player continues past the line shown, once it is ready. False if it cannot be continued now. */
  advance(): boolean {
    const v = this.view;
    if (v?.kind !== 'line' || !v.ready) return false;
    this.next(false);
    return true;
  }

  /** Move the pick `by` answers down (up when negative), round from the last to the first. False if no choices show. */
  step(by: number): boolean {
    const p = this.playing;
    if (p?.phase !== 'choices') return false;
    p.highlight = wrapIndex(p.highlight + by, this.options(p).length);
    return true;
  }

  /** Send the option picked (see `choose`). */
  chooseHighlighted(): boolean {
    const p = this.playing;
    return p?.phase === 'choices' ? this.choose(p.highlight) : false;
  }

  /**
   * The player answers with option `i` (0-based, as shown): it goes out at once ("Continue" goes on). False if
   * no choices wait, `i` is out of range, or they have not shown long enough yet.
   */
  choose(i: number): boolean {
    const p = this.playing;
    const v = this.view;
    if (!p || v?.kind !== 'choices' || !v.ready || i < 0 || i >= v.options.length) return false;
    if (i === p.left.length) {
      this.finish();
      return true;
    }
    const k = p.left.splice(i, 1)[0];
    const choice = p.conv.choices![k];
    this.answers.set(p.conv.id, k);
    p.chosen = k;
    p.phase = 'send';
    p.shown = { who: choice.who, text: choice.text };
    const o = this.opts;
    p.t = o.talkBase + o.talkPerChar * choice.text.length;
    return true;
  }

  /**
   * Cut short the conversations named: the one playing stops where it is (a call broken off as the player answers
   * it), those queued are dropped. Each still counts as played. True if anything was cut.
   */
  cut(ids: string[]): boolean {
    const n = this.queue.length;
    this.queue = this.queue.filter((c) => !ids.includes(c.id));
    if (!this.playing || !ids.includes(this.playing.conv.id)) return this.queue.length < n;
    this.playing = null;
    this.wait = this.opts.gap;
    return true;
  }

  /** Stop at once: nothing shows and nothing waits (what is queued is dropped, still counted as played). */
  clear(): void {
    this.queue = [];
    this.playing = null;
  }

  private readTime(text: string): number {
    const o = this.opts;
    return Math.min(o.readMax, o.readBase + o.readPerChar * text.length);
  }

  /** On to the next line (after its pause), or the choices on their own, or the end. */
  private next(first: boolean): void {
    const p = this.playing!;
    p.index++;
    p.phase = 'wait';
    p.ask = false;
    if (p.index >= p.lines.length) {
      // Choices with no line to go with: the opening had none, or a reply is over and more can be asked.
      const again = p.replying ? !!p.conv.many && p.left.length > 0 : !!p.conv.choices?.length && p.lines.length === 0;
      if (!again) return this.finish();
      p.ask = true;
      p.shown = null;
      p.t = first ? 0 : this.opts.lineGap;
    } else {
      const l = p.lines[p.index];
      p.t = (first ? 0 : this.opts.lineGap) + Math.max(0, l.pause ?? 0);
      p.shown = { who: l.who, text: l.text };
    }
    if (p.t <= 0) this.show();
  }

  private show(): void {
    const p = this.playing!;
    // The last line of the opening, in a conversation with choices, is shown with them.
    p.phase = p.ask || (!p.replying && !!p.conv.choices?.length && p.index === p.lines.length - 1) ? 'choices' : 'line';
    p.t = 0;
    p.highlight = 0;
  }

  /** The answer has gone out: the reply comes back. */
  private reply(): void {
    const p = this.playing!;
    p.lines = p.conv.choices![p.chosen!].reply;
    p.index = -1;
    p.replying = true;
    this.next(false);
  }

  private finish(): void {
    const p = this.playing!;
    const id = p.conv.id;
    const choice = p.chosen;
    this.playing = null;
    this.finished.add(id);
    this.wait = this.opts.gap;
    this.onDone(id, choice);
  }
}

/** `i` brought into 0..n-1, round past either end (a list stepped through with the arrows). */
export function wrapIndex(i: number, n: number): number {
  return n > 0 ? ((i % n) + n) % n : 0;
}
