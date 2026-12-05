/** F3 debug overlay: fps, frame time, draw calls, triangles, camera position. */
import type { WebGLRenderer, Vector3 } from 'three';

export class Overlay {
  private el: HTMLDivElement;
  private frames = 0;
  private acc = 0;
  private fps = 0;
  private worst = 0;
  visible = false;

  /** `at`: screen position (CSS lengths); the editor puts it inside its viewport, clear of the panels. */
  constructor(at: { top: string; left: string } = { top: '8px', left: '8px' }) {
    this.el = document.createElement('div');
    Object.assign(this.el.style, {
      position: 'fixed', top: at.top, left: at.left, padding: '6px 8px', font: '12px/1.4 var(--font)', fontVariantNumeric: 'tabular-nums',
      color: '#f3e6cf', background: 'rgba(30,24,40,0.6)', whiteSpace: 'pre', pointerEvents: 'none', display: 'none', zIndex: '20',
    });
    document.body.appendChild(this.el);
  }

  toggle(): void {
    this.setVisible(!this.visible);
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.el.style.display = on ? 'block' : 'none';
  }

  update(dt: number, renderer: WebGLRenderer, cam: Vector3, extra: string): void {
    this.frames++;
    this.acc += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.acc < 0.5) return;
    this.fps = this.frames / this.acc;
    const worst = this.worst;
    this.frames = 0;
    this.acc = 0;
    this.worst = 0;
    if (!this.visible) return;
    const r = renderer.info.render;
    this.el.textContent =
      `fps ${this.fps.toFixed(0)}  worst ${(worst * 1000).toFixed(1)} ms\n` +
      `draw calls ${r.calls}  tris ${(r.triangles / 1000).toFixed(0)}k\n` +
      `pos ${cam.x.toFixed(1)} ${cam.y.toFixed(1)} ${cam.z.toFixed(1)}\n${extra}`;
  }

  get currentFps(): number {
    return this.fps;
  }
}
