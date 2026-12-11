/**
 * A scene's title, faded in over the view as play begins and faded out again
 * (timings in config.story.titleCard). Only counts time it is given.
 */
import { config } from '../config';

export class TitleCard {
  private el: HTMLDivElement;
  private t = -1;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'title-card';
    this.el.innerHTML = `<style>
      .title-card{position:fixed;left:0;right:0;top:30%;z-index:14;pointer-events:none;text-align:center;opacity:0;
        font-family:var(--font);font-weight:700;font-size:46px;letter-spacing:.06em;color:#ffe3b8;
        text-shadow:0 2px 18px rgba(20,14,26,.6)}
    </style><span></span>`;
    document.body.appendChild(this.el);
  }

  play(text: string): void {
    this.el.querySelector('span')!.textContent = text;
    this.t = 0;
  }

  update(dt: number): void {
    if (this.t < 0) return;
    const c = config.story.titleCard;
    this.t += dt;
    const t = this.t - c.delay;
    const a = t < 0 ? 0 : t < c.fadeIn ? t / c.fadeIn : t < c.fadeIn + c.hold ? 1 : 1 - (t - c.fadeIn - c.hold) / c.fadeOut;
    this.el.style.opacity = String(Math.max(0, Math.min(1, a)));
    if (t > c.fadeIn + c.hold + c.fadeOut) this.t = -1;
  }
}
