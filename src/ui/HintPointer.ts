/**
 * A scene's hint, when its place is out of view: a soft chevron near the edge
 * of the screen, pointing the way to turn (src/story/hints.ts edgePointer).
 * It shows once the place has been out of view a moment, and fades out as
 * the place comes into view.
 */
export class HintPointer {
  private el: HTMLDivElement;
  private arrow: HTMLDivElement;
  private on = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'hint-pointer';
    this.el.innerHTML = `<style>
      .hint-pointer{position:fixed;inset:0;z-index:14;pointer-events:none;opacity:0;transition:opacity .6s ease}
      .hint-pointer.on{opacity:1}
      .hint-pointer .arrow{position:absolute;left:0;top:0;width:46px;height:46px;margin:-23px 0 0 -23px;
        filter:drop-shadow(0 1px 5px rgba(20,14,26,.85))}
      .hint-pointer svg{width:100%;height:100%;animation:hint-nudge 1.6s ease-in-out infinite}
      @keyframes hint-nudge{0%,100%{transform:translateX(0);opacity:.75}50%{transform:translateX(5px);opacity:1}}
    </style><div class="arrow"><svg viewBox="0 0 34 34" aria-hidden="true">
      <path d="M10 5 L24 17 L10 29" fill="none" stroke="#FFD49A" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg></div>`;
    this.arrow = this.el.querySelector('.arrow') as HTMLDivElement;
    document.body.appendChild(this.el);
  }

  /** Point from the screen's middle toward (x, y) in NDC, at `angle` (radians, counterclockwise from right); or hide on null. */
  show(p: { x: number; y: number; angle: number } | null): void {
    if (p) {
      const w = window.innerWidth, h = window.innerHeight;
      this.arrow.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) rotate(${-p.angle}rad)`;
    }
    if (!!p !== this.on) {
      this.on = !!p;
      this.el.classList.toggle('on', this.on);
    }
  }
}
