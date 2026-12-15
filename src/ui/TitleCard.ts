/**
 * A scene's title, faded in over the view as play begins and faded out again
 * (timings in config.story.titleCard): its chapter ("Chapter One") small
 * above, a short rule, the title, on a soft dark wash so it reads over a
 * bright sky. It rises a little and its letters settle as it comes in. Only
 * counts time it is given.
 */
import { config } from '../config';

export class TitleCard {
  private el: HTMLDivElement;
  private eyebrow: HTMLDivElement;
  private title: HTMLDivElement;
  private t = -1;
  private lead = 0;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'title-card';
    this.el.innerHTML = `<style>
      .title-card{position:fixed;left:0;right:0;top:24%;z-index:14;pointer-events:none;opacity:0;
        display:flex;flex-direction:column;align-items:center;gap:14px;padding:46px 0 50px;
        font-family:var(--font);color:#ffe3b8;text-align:center;
        background:radial-gradient(ellipse 34% 50% at 50% 50%,rgba(20,14,26,.42),rgba(20,14,26,0));
        text-shadow:0 2px 18px rgba(20,14,26,.55)}
      .title-card .eyebrow{font-size:20px;font-weight:700;letter-spacing:.32em;text-transform:uppercase;color:#f2b46f}
      .title-card .eyebrow:empty,.title-card .eyebrow:empty+.rule{display:none}
      .title-card .rule{width:44px;height:2px;background:#f2b46f;opacity:.85;border-radius:1px}
      .title-card .title{font-weight:700;font-size:66px;line-height:1.05;letter-spacing:var(--track,.06em)}
    </style><div class="eyebrow"></div><div class="rule"></div><div class="title"></div>`;
    this.eyebrow = this.el.querySelector('.eyebrow')!;
    this.title = this.el.querySelector('.title')!;
    document.body.appendChild(this.el);
  }

  /** Show a title (with its chapter above, if it has one), `lead` s later than usual (a screen of pages still fading out over it). */
  play(text: string, lead = 0, chapter: string | null = null): void {
    this.title.textContent = text;
    this.eyebrow.textContent = chapter ?? '';
    this.t = 0;
    this.lead = lead;
    this.el.style.opacity = '0';
  }

  /** Take the title away at once (a menu over it, another scene). */
  clear(): void {
    this.t = -1;
    this.el.style.opacity = '0';
  }

  update(dt: number): void {
    if (this.t < 0) return;
    const c = config.story.titleCard;
    this.t += dt;
    const t = this.t - c.delay - this.lead;
    const a = Math.max(0, Math.min(1, t < 0 ? 0 : t < c.fadeIn ? t / c.fadeIn : t < c.fadeIn + c.hold ? 1 : 1 - (t - c.fadeIn - c.hold) / c.fadeOut));
    // Coming in, it rises and its letters draw together; going, it only fades.
    const rise = t < c.fadeIn ? 1 - easeOut(Math.max(0, t) / c.fadeIn) : 0;
    this.el.style.opacity = String(a);
    this.el.style.transform = `translateY(${(rise * c.rise).toFixed(2)}px)`;
    this.el.style.setProperty('--track', `${(0.06 + rise * c.track).toFixed(3)}em`);
    if (t > c.fadeIn + c.hold + c.fadeOut) this.t = -1;
  }
}

const easeOut = (x: number) => 1 - (1 - x) ** 3;
