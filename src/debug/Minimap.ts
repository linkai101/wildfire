/**
 * Top-down map of the playable area only (north = -Z up, east = +X right).
 * Used by the game's debug tools (?debug=1, then M) and by the editor as an
 * overview you can click to jump to.
 *
 * Three layers, drawn every visible frame:
 *  - ground: ground colour, hillshade, contours and the lake, baked from the
 *    same fields the terrain uses (progressively, a few ms per frame)
 *  - trees and rocks: dots at every vegetation instance (redrawn on rebuild)
 *  - pins (the editor's dressing areas and triggers), the viewer's arrow and view wedge
 */
import { config } from '../config';
import { hexToSrgb, linearChannelToSrgb, type RGB } from '../art/color';
import type { HeightSampler } from '../world/HeightSampler';
import type { WorldFields } from '../world/fields';
import { smoothstep } from '../world/noise';

/** What the map reads from the world (World satisfies this). */
export interface MapSource {
  readonly sampler: HeightSampler;
  readonly fields: WorldFields;
  readonly level: { terrain: { size: number; center?: [number, number] } };
  readonly vegetation: { forEachInstance(fn: (x: number, z: number, rock: boolean) => void): void };
}

export interface MapPin {
  x: number;
  z: number;
  color: string;
  shape: 'dot' | 'square' | 'arrow' | 'circle';
  /** Facing (level rotationY) for arrows. */
  yaw?: number;
  /** Circle radius in metres. */
  radius?: number;
  selected?: boolean;
}

/** The viewer: position and horizontal forward direction. */
export interface MapView {
  x: number;
  z: number;
  fx: number;
  fz: number;
  /** What the view is centred on (the editor's pivot): drawn as a ring joined to the viewer. */
  focus?: { x: number; z: number };
}

export interface MinimapOptions {
  corner?: 'bottom-left' | 'bottom-right';
  /** Clicking or dragging on the map reports a world point (editor: look there). */
  onPick?: (x: number, z: number) => void;
}

const STYLE = `
.minimap{position:fixed;z-index:15;padding:4px;background:rgba(30,24,40,.6);line-height:0}
.minimap[hidden]{display:none}
.minimap canvas{display:block}
.minimap.pick canvas{cursor:crosshair}
`;

export class Minimap {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private ground: HTMLCanvasElement;
  private groundCtx: CanvasRenderingContext2D;
  private groundImg: ImageData;
  private trees: HTMLCanvasElement;
  private heights: Float32Array;
  private bakeRow = 0;
  private baked = false;
  private treesDirty = true;
  private size: number;
  private half: number;
  /** Centre of the mapped square (the playable area). */
  private cx = 0;
  private cz = 0;
  private res: number;
  private px = 0;

  constructor(
    private src: MapSource,
    opts: MinimapOptions = {},
  ) {
    if (!document.getElementById('minimap-style')) {
      const style = document.createElement('style');
      style.id = 'minimap-style';
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    const m = config.minimap;
    this.size = src.level.terrain.size;
    this.half = this.size / 2;
    [this.cx, this.cz] = src.level.terrain.center ?? [0, 0];
    this.res = m.resolution;
    this.heights = new Float32Array(this.res * this.res);

    this.el = document.createElement('div');
    this.el.className = 'minimap';
    this.el.hidden = true;
    const margin = '8px';
    this.el.style.bottom = margin;
    if ((opts.corner ?? 'bottom-left') === 'bottom-left') this.el.style.left = margin;
    else this.el.style.right = margin;

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.ground = document.createElement('canvas');
    this.ground.width = this.ground.height = this.res;
    this.groundCtx = this.ground.getContext('2d')!;
    this.groundImg = this.groundCtx.createImageData(this.res, this.res);
    this.trees = document.createElement('canvas');
    this.resize();
    this.el.append(this.canvas);
    document.body.appendChild(this.el);

    if (opts.onPick) {
      this.el.classList.add('pick');
      const pick = (e: PointerEvent) => {
        const r = this.canvas.getBoundingClientRect();
        const u = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        const v = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
        opts.onPick!(this.cx + (u - 0.5) * this.size, this.cz + (v - 0.5) * this.size);
      };
      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.canvas.setPointerCapture(e.pointerId);
        pick(e);
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (e.buttons & 1 && this.canvas.hasPointerCapture(e.pointerId)) pick(e);
      });
      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  setVisible(on: boolean): void {
    this.el.hidden = !on;
  }

  toggle(): void {
    this.setVisible(!this.visible);
  }

  /** The world was rebuilt: redraw tree dots (the ground only changes with terrain, which is not edited). */
  invalidateTrees(): void {
    this.treesDirty = true;
  }

  /** Draw a frame (no-op while hidden). */
  update(view: MapView | null, pins: readonly MapPin[]): void {
    if (this.el.hidden) return;
    this.resize();
    if (!this.baked) this.bakeSome();
    if (this.treesDirty) this.drawTrees();
    const ctx = this.ctx;
    const S = this.px;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(this.ground, 0, 0, S, S);
    ctx.drawImage(this.trees, 0, 0);
    const k = S / this.size;
    const dpr = S / config.minimap.size;
    this.drawPlayArea(k, dpr);
    for (const p of pins) this.drawPin(p, k, dpr);
    if (view) this.drawViewer(view, k, dpr);
    this.drawScale(k, dpr);
  }

  /** Map pixel (device) for a world point. */
  private toMap(x: number, z: number, k: number): [number, number] {
    return [(x - this.cx + this.half) * k, (z - this.cz + this.half) * k];
  }

  private resize(): void {
    const m = config.minimap;
    const px = Math.round(m.size * Math.min(2, window.devicePixelRatio || 1));
    if (px === this.px) return;
    this.px = px;
    this.canvas.width = this.canvas.height = px;
    this.canvas.style.width = this.canvas.style.height = `${m.size}px`;
    this.trees.width = this.trees.height = px;
    this.treesDirty = true;
  }

  /** Bake ground rows until this frame's budget is spent. */
  private bakeSome(): void {
    const m = config.minimap;
    const { sampler: s, fields } = this.src;
    const N = this.res;
    const cell = this.size / N;
    const data = this.groundImg.data;
    const L = normalize(m.light);
    const water = hexToSrgb(m.waterColor);
    const nrm: [number, number, number] = [0, 1, 0];
    const col: RGB = [0, 0, 0];
    const t0 = performance.now();
    while (this.bakeRow < N && performance.now() - t0 < m.bakeBudgetMs) {
      const j = this.bakeRow++;
      const z = this.cz - this.half + (j + 0.5) * cell;
      for (let i = 0; i < N; i++) {
        const x = this.cx - this.half + (i + 0.5) * cell;
        const h = s.height(x, z);
        this.heights[j * N + i] = h;
        s.normal(x, z, cell, nrm);
        fields.groundColor(x, z, h, nrm[1], col);
        // Hillshade relative to flat ground, so level areas keep their true colour.
        const lambert = Math.max(0, nrm[0] * L[0] + nrm[1] * L[1] + nrm[2] * L[2]);
        const shade = Math.max(0.3, 1 + m.hillshade * (lambert - L[1]));
        let r = linearChannelToSrgb(col[0] * shade);
        let g = linearChannelToSrgb(col[1] * shade);
        let b = linearChannelToSrgb(col[2] * shade);
        // Only the lake holds water: low ground elsewhere can sit below its level.
        const depth = s.lake && s.lake.distance(x, z) < 0 ? s.waterDepth(x, z) : 0;
        if (depth > 0) {
          const w = smoothstep(0, 1.2, depth);
          const deep = 1 - 0.25 * smoothstep(0, 6, depth);
          r += (water[0] * deep - r) * w;
          g += (water[1] * deep - g) * w;
          b += (water[2] * deep - b) * w;
        }
        const o = (j * N + i) * 4;
        data[o] = r * 255;
        data[o + 1] = g * 255;
        data[o + 2] = b * 255;
        data[o + 3] = 255;
      }
    }
    if (this.bakeRow >= N) {
      this.drawContours();
      this.baked = true;
    }
    this.groundCtx.putImageData(this.groundImg, 0, 0);
  }

  /** Darken pixels where the height crosses a contour step (above water). */
  private drawContours(): void {
    const m = config.minimap;
    const N = this.res;
    const H = this.heights;
    const data = this.groundImg.data;
    const wl = this.src.sampler.waterLevel ?? -Infinity;
    const k = 1 - m.contourStrength;
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const h = H[j * N + i];
        if (h < wl) continue;
        const c = Math.floor(h / m.contourStep);
        if (c === Math.floor(H[j * N + i + 1] / m.contourStep) && c === Math.floor(H[(j + 1) * N + i] / m.contourStep)) continue;
        const o = (j * N + i) * 4;
        data[o] *= k;
        data[o + 1] *= k;
        data[o + 2] *= k;
      }
    }
  }

  private drawTrees(): void {
    this.treesDirty = false;
    const m = config.minimap;
    const ctx = this.trees.getContext('2d')!;
    const S = this.px;
    const k = S / this.size;
    const r = Math.max(0.6, (m.treeDot * S) / this.res);
    ctx.clearRect(0, 0, S, S);
    const draw = (rock: boolean) => {
      ctx.fillStyle = rock ? m.rockColor : m.treeColor;
      ctx.globalAlpha = rock ? 0.8 : 0.7;
      ctx.beginPath();
      this.src.vegetation.forEachInstance((x, z, isRock) => {
        if (isRock !== rock || Math.abs(x - this.cx) > this.half || Math.abs(z - this.cz) > this.half) return;
        const [u, v] = this.toMap(x, z, k);
        ctx.moveTo(u + r, v);
        ctx.arc(u, v, r, 0, Math.PI * 2);
      });
      ctx.fill();
    };
    draw(false);
    draw(true);
    ctx.globalAlpha = 1;
  }

  private drawPin(p: MapPin, k: number, dpr: number): void {
    const ctx = this.ctx;
    const [u, v] = this.toMap(p.x, p.z, k);
    const sel = !!p.selected;
    const s = (sel ? 4.5 : 3.5) * dpr;
    ctx.lineWidth = (sel ? 2 : 1) * dpr;
    ctx.strokeStyle = sel ? config.minimap.selectedColor : 'rgba(20,16,28,.85)';
    ctx.fillStyle = p.color;
    ctx.beginPath();
    if (p.shape === 'circle') {
      ctx.arc(u, v, Math.max(s, (p.radius ?? 0) * k), 0, Math.PI * 2);
      ctx.globalAlpha = 0.18;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = sel ? config.minimap.selectedColor : p.color;
      ctx.stroke();
      return;
    }
    if (p.shape === 'square') ctx.rect(u - s, v - s, s * 2, s * 2);
    else if (p.shape === 'arrow') arrowPath(ctx, u, v, -Math.sin(p.yaw ?? 0), -Math.cos(p.yaw ?? 0), s * 1.3);
    else ctx.arc(u, v, s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawViewer(view: MapView, k: number, dpr: number): void {
    const m = config.minimap;
    const ctx = this.ctx;
    const S = this.px;
    // Keep the arrow on the map edge when the viewer is outside (free fly).
    const [u0, v0] = this.toMap(view.x, view.z, k);
    const u = Math.min(S - 2 * dpr, Math.max(2 * dpr, u0));
    const v = Math.min(S - 2 * dpr, Math.max(2 * dpr, v0));
    if (view.focus) {
      const [fu, fv] = this.toMap(view.focus.x, view.focus.z, k);
      ctx.strokeStyle = m.playerColor;
      ctx.lineWidth = 1.5 * dpr;
      ctx.globalAlpha = 0.6;
      ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.lineTo(fu, fv);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      const r = 5 * dpr;
      ctx.strokeStyle = 'rgba(20,16,28,.9)';
      ctx.lineWidth = 3.5 * dpr;
      ctx.beginPath();
      ctx.arc(fu, fv, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = m.playerColor;
      ctx.lineWidth = 1.75 * dpr;
      ctx.beginPath();
      ctx.arc(fu, fv, r, 0, Math.PI * 2);
      ctx.moveTo(fu - r * 1.8, fv);
      ctx.lineTo(fu - r * 0.5, fv);
      ctx.moveTo(fu + r * 0.5, fv);
      ctx.lineTo(fu + r * 1.8, fv);
      ctx.moveTo(fu, fv - r * 1.8);
      ctx.lineTo(fu, fv - r * 0.5);
      ctx.moveTo(fu, fv + r * 0.5);
      ctx.lineTo(fu, fv + r * 1.8);
      ctx.stroke();
    }
    const len = Math.hypot(view.fx, view.fz) || 1;
    const fx = view.fx / len;
    const fz = view.fz / len;
    const a = Math.atan2(fz, fx);
    const spread = 0.55;
    ctx.globalAlpha = m.viewAlpha;
    ctx.fillStyle = m.playerColor;
    ctx.beginPath();
    ctx.moveTo(u, v);
    ctx.arc(u, v, m.viewLength * k, a - spread, a + spread);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    arrowPath(ctx, u, v, fx, fz, 6 * dpr);
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = 'rgba(20,16,28,.9)';
    ctx.stroke();
    ctx.fill();
  }

  /** 100 m scale bar, bottom left. */
  /** The play area's edge, dashed (the rest of the square is seen but not walked). */
  private drawPlayArea(k: number, dpr: number): void {
    const area = this.src.fields.playArea;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = config.minimap.playAreaColor;
    ctx.lineWidth = 1.5 * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.beginPath();
    area.forEach(([x, z], i) => {
      const [mx, my] = this.toMap(x, z, k);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private drawScale(k: number, dpr: number): void {
    const ctx = this.ctx;
    const S = this.px;
    const len = 100 * k;
    const x = 6 * dpr;
    const y = S - 7 * dpr;
    ctx.strokeStyle = 'rgba(255,243,220,.9)';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(x, y - 3 * dpr);
    ctx.lineTo(x, y);
    ctx.lineTo(x + len, y);
    ctx.lineTo(x + len, y - 3 * dpr);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,243,220,.9)';
    ctx.font = `${10 * dpr}px ${getComputedStyle(document.body).fontFamily}`;
    ctx.fillText('100 m', x + len + 4 * dpr, y);
    ctx.fillText('N', S / 2 - 3 * dpr, 12 * dpr);
  }
}

/** A dart pointing along (fx, fz) in map space. */
function arrowPath(ctx: CanvasRenderingContext2D, u: number, v: number, fx: number, fz: number, s: number): void {
  const px = -fz;
  const pz = fx;
  ctx.moveTo(u + fx * s * 1.4, v + fz * s * 1.4);
  ctx.lineTo(u - fx * s + px * s, v - fz * s + pz * s);
  ctx.lineTo(u - fx * s * 0.4, v - fz * s * 0.4);
  ctx.lineTo(u - fx * s - px * s, v - fz * s - pz * s);
  ctx.closePath();
}

function normalize(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
