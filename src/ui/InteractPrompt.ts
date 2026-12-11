/**
 * The one piece of on-screen text in play: a quiet line low in the frame
 * naming what the interact key will do ("E  Climb up"). Shown only
 * while an interactable is in reach; config.interact.prompt turns it off.
 */
export class InteractPrompt {
  private el: HTMLDivElement;
  private shown: string | null = null;

  constructor() {
    this.el = document.createElement('div');
    this.el.innerHTML = `<style>
      .interact-prompt{position:fixed;left:50%;bottom:14%;transform:translateX(-50%);z-index:15;pointer-events:none;
        font-family:var(--font);font-size:15px;letter-spacing:.04em;color:#f6e7cf;text-shadow:0 1px 6px rgba(20,14,26,.8);
        opacity:0;transition:opacity .25s ease}
      .interact-prompt.low{bottom:9%}
      .interact-prompt kbd{font:inherit;font-weight:700;color:#2a1d24;background:#f2b46f;border-radius:2px;padding:1px 7px;margin-right:9px}
    </style><span></span>`;
    this.el.className = 'interact-prompt';
    document.body.appendChild(this.el);
  }

  /** Sit lower, under the radio's subtitles while they show. */
  setLow(on: boolean): void {
    this.el.classList.toggle('low', on);
  }

  /** Show `text` with its key, or hide on null. */
  show(text: string | null, key = 'E'): void {
    const label = text === null ? null : `${key}|${text}`;
    if (label === this.shown) return;
    this.shown = label;
    if (text !== null) {
      const span = this.el.querySelector('span')!;
      span.innerHTML = '';
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      span.append(kbd, document.createTextNode(text));
    }
    this.el.style.opacity = text === null ? '0' : '1';
  }
}
