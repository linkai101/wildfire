/** A full-screen colour overlay for fades (interactions, later cuts). Opacity 0 hides it. */
export class Fader {
  private el: HTMLDivElement;

  constructor(color: string) {
    this.el = document.createElement('div');
    Object.assign(this.el.style, { position: 'fixed', inset: '0', background: color, opacity: '0', pointerEvents: 'none', zIndex: '20', display: 'none' });
    document.body.appendChild(this.el);
  }

  set(alpha: number, color?: string): void {
    if (color) this.el.style.background = color;
    this.el.style.opacity = String(alpha);
    this.el.style.display = alpha > 0 ? 'block' : 'none';
  }
}
