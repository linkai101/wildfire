/**
 * Pages on screen (src/story/pages.ts): the world hidden behind a field of
 * colour, a few lines of words in the middle, each page's words fading in.
 * The field eases from one page's colour to the next. Answers sit under the
 * words in a list, the picked one on an accent tag (the up and down arrows
 * pick it, Space takes it); "Space Continue" once a page has been read. The
 * words are always centred in the screen: the answers hang below them,
 * an answer typed into the sentence comes letter by letter in place,
 * taking no room, so a page with answers sits where one without does. As the
 * last page goes, the screen fades out onto the world. Timings and colours in
 * config.story.pages.
 */
import { config } from '../config';
import type { PageView } from '../story/pages';
import { ARROW_KEYS } from './Subtitles';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Escaped words, with *emphasis* in italics and a blank line between paragraphs. */
const words = (s: string) =>
  esc(s)
    .split(/\n\s*\n/)
    .map((p) => `<p>${p.replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/\n/g, '<br>')}</p>`)
    .join('');

export class PageScreen {
  private el: HTMLDivElement;
  private text: HTMLDivElement;
  private choices: HTMLDivElement;
  private hint: HTMLDivElement;
  private index = -1;
  private shownText = '';
  private shownChoices = '';
  private on = false;

  constructor() {
    const c = config.story.pages;
    this.el = document.createElement('div');
    this.el.className = 'page-screen';
    this.el.innerHTML = `<style>
      .page-screen{position:fixed;inset:0;z-index:19;pointer-events:none;display:flex;align-items:center;justify-content:center;
        background:${c.color};color:${c.text};font-family:var(--font);opacity:0;visibility:hidden;
        transition:opacity ${c.out}s ease ${c.outHold}s,visibility 0s linear ${c.out + c.outHold}s,background-color ${c.colorFade}s ease}
      .page-screen.on{opacity:1;visibility:visible;transition:opacity .4s ease,visibility 0s,background-color ${c.colorFade}s ease}
      .page-screen .stack{position:relative;width:min(640px,80vw)}
      .page-screen .words{font-family:var(--font-text);font-size:27px;line-height:1.6;letter-spacing:.01em;text-align:center;opacity:0;transform:translateY(6px)}
      .page-screen .words.in{opacity:1;transform:none;transition:opacity ${c.textIn}s ease,transform ${c.textIn * 1.4}s cubic-bezier(.2,.7,.2,1)}
      .page-screen .words p{margin:0 0 .8em}
      .page-screen .words p:last-child{margin-bottom:0}
      .page-screen .words em{font-style:italic;opacity:.85}
      .page-screen .words .ghost{visibility:hidden}
      .page-screen .answers{position:absolute;top:100%;left:50%;transform:translateX(-50%);
        display:flex;flex-direction:column;align-items:flex-start;gap:4px;margin-top:26px;border-left:2px solid ${c.text}cc;padding:3px 0;
        opacity:0;transition:opacity .5s ease}
      .page-screen .answers.show{opacity:.55}
      .page-screen .answers.ready{opacity:1}
      .page-screen .answers:empty{display:none}
      .page-screen .opt{font-family:var(--font-text);font-size:22px;line-height:1.3;padding:4px 32px 5px 12px;white-space:nowrap;transition:background-color .15s ease;
        clip-path:polygon(0 0,calc(100% - 14px) 0,100% 50%,calc(100% - 14px) 100%,0 100%)}
      .page-screen .opt.on{background:${c.accent};color:#2a1d24}
      .page-screen .keys{position:absolute;left:50%;transform:translateX(-50%);bottom:${config.ui.dock.bottom}%;white-space:nowrap;font-size:19px;font-weight:400;letter-spacing:.16em;text-transform:uppercase;
        display:flex;align-items:center;gap:10px;opacity:0;transition:opacity .4s ease}
      .page-screen .keys.ready{opacity:.75}
      .page-screen kbd{font:inherit;font-size:14px;letter-spacing:.04em;color:#2a1d24;background:${c.accent};border-radius:2px;padding:2px 6px}
      .page-screen .keys .gap{width:12px}
      .page-screen .keys .arrows{display:inline-flex;gap:3px}
    </style><div class="stack"><div class="words"></div><div class="answers"></div></div><div class="keys"></div>`;
    this.text = this.el.querySelector('.words')!;
    this.choices = this.el.querySelector('.answers')!;
    this.hint = this.el.querySelector('.keys')!;
    document.body.appendChild(this.el);
  }

  /** Show a page, or fade out onto the world (null). */
  show(v: PageView | null): void {
    if (!v) {
      if (this.on) {
        this.on = false;
        this.el.classList.remove('on');
      }
      this.index = -1;
      return;
    }
    if (!this.on) {
      this.on = true;
      this.el.classList.add('on');
    }
    this.el.style.backgroundColor = v.color ?? config.story.pages.color;
    if (v.index !== this.index) {
      this.index = v.index;
      // The words come in afresh: off, then (next frame) fading in.
      this.text.classList.remove('in');
      this.text.innerHTML = this.shownText = this.render(v);
      void this.text.offsetWidth;
      this.text.classList.add('in');
      this.shownChoices = '';
    } else {
      // The same page: an answer typing itself into it.
      const html = this.render(v);
      if (html !== this.shownText) this.text.innerHTML = this.shownText = html;
    }
    const n = v.choices?.length ?? 0;
    const opts = (v.choices ?? []).map((o, i) => `<span class="opt ${i === v.highlight ? 'on' : ''}">${esc(o)}</span>`).join('');
    if (opts !== this.shownChoices) {
      this.choices.innerHTML = opts;
      this.shownChoices = opts;
    }
    this.choices.classList.toggle('show', n > 0);
    this.choices.classList.toggle('ready', n > 0 && v.ready);
    const keys = n
      ? `${n > 1 ? `${ARROW_KEYS}<span>Choose</span><span class="gap"></span>` : ''}<kbd>Space</kbd><span>Answer</span>`
      : `<kbd>Space</kbd><span>Continue</span>`;
    if (this.hint.innerHTML !== keys) this.hint.innerHTML = keys;
    this.hint.classList.toggle('ready', v.ready);
  }

  /** A page's words; one being typed into holds the room for what is still to come (nothing moves as it types). */
  private render(v: PageView): string {
    if (v.shown === undefined || v.shown >= v.text.length) return words(v.text);
    return `<p>${esc(v.text.slice(0, v.shown))}<span class="ghost">${esc(v.text.slice(v.shown))}</span></p>`;
  }

  /** Gone at once, with no fade (another scene put in its place while the screen is dark). */
  hideNow(): void {
    this.show(null);
    this.el.style.transition = 'none';
    void this.el.offsetWidth;
    this.el.style.transition = '';
  }

  /** The screen is up (the world hidden). */
  get covering(): boolean {
    return this.on;
  }

  dispose(): void {
    this.el.remove();
  }
}
