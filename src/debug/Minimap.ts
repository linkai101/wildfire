/**
 * Top-down map around the viewer (north = -Z up, east = +X right), the
 * viewer always in the middle. Used by the game's debug tools (?debug=1,
 * then M).
 *
 * The walkable world (WorldFields.walkable) and `minimap.margin` around it
 * are baked once into two images, and each frame draws the window of
 * `minimap.viewSpan` metres around the viewer from them:
 *  - ground: ground colour, hillshade, contours and the lake, baked from the
 *    same fields the terrain uses (progressively, a few ms per frame, rows
 *    nearest the viewer first)
 *  - trees and rocks: dots at every vegetation instance (redrawn on rebuild)
 * Over them: the bounds (dashed), the viewer's arrow and view wedge, and a scale bar.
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
  readonly vegetation: { forEachInstance(fn: (x: number, z: number, rock: boolean) => void): void };
}

/** The viewer: position and horizontal forward direction. */
export interface MapView {
  x: number;
  z: number;
  fx: number;
  fz: number;
}

const STYLE = `
.minimap{position:fixed;z-index:15;padding:4px;background:rgba(30,24,40,.6);line-height:0}
.minimap[hidden]{display:none}
.minimap canvas{display:block}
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
  /** Rows still to bake, nearest the viewer first (set on the first frame). */
  private rows: number[] | null = null;
  private baked = false;
  private treesDirty = true;
  /** The baked region's north-west corner (m), size in pixels, and metres per pixel. */
  private x0: number;
  private z0: number;
  private w: number;
  private h: number;
  private cell: number;
  private px = 0;

  constructor(private src: MapSource) {
    if (!document.getElementById('minimap-style')) {
      const style = document.createElement('style');
      style.id = 'minimap-style';
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
    const m = config.minimap;
    const r = src.fields.walkable;
    this.cell = m.metresPerPixel;
    this.x0 = r.minX - m.margin;
    this.z0 = r.minZ - m.margin;
    this.w = Math.ceil((r.maxX + m.margin - this.x0) / this.cell);
    this.h = Math.ceil((r.maxZ + m.margin - this.z0) / this.cell);
    this.heights = new Float32Array(this.w * this.h);

    this.el = document.createElement('div');
    this.el.className = 'minimap';
    this.el.hidden = true;
    this.el.style.bottom = this.el.style.left = '8px';

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.ground = document.createElement('canvas');
    this.ground.width = this.w;
    this.ground.height = this.h;
    this.groundCtx = this.ground.getContext('2d')!;
    this.groundImg = this.groundCtx.createImageData(this.w, this.h);
    this.trees = document.createElement('canvas');
    this.trees.width = this.w * m.treeScale;
    this.trees.height = this.h * m.treeScale;
    this.resize();
    this.el.append(this.canvas);
    document.body.appendChild(this.el);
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

  /** Draw a frame around the viewer (no-op while hidden). */
  update(view: MapView): void {
    if (this.el.hidden) return;
    const m = config.minimap;
    this.resize();
    if (!this.baked) this.bakeSome(view);
    if (this.treesDirty) this.drawTrees();
    const ctx = this.ctx;
    const S = this.px;
    const k = S / m.viewSpan;
    const dpr = S / m.size;
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = m.offMapColor;
    ctx.fillRect(0, 0, S, S);
    // The window around the viewer, in baked pixels (drawImage clips what falls off the image).
    const sw = m.viewSpan / this.cell;
    const sx = (view.x - this.x0) / this.cell - sw / 2;
    const sz = (view.z - this.z0) / this.cell - sw / 2;
    ctx.drawImage(this.ground, sx, sz, sw, sw, 0, 0, S, S);
    const t = m.treeScale;
    ctx.drawImage(this.trees, sx * t, sz * t, sw * t, sw * t, 0, 0, S, S);
    const toMap = (x: number, z: number): [number, number] => [(x - view.x) * k + S / 2, (z - view.z) * k + S / 2];
    this.drawBounds(toMap, dpr);
    this.drawViewer(view, k, dpr);
    this.drawScale(k, dpr);
  }

  private resize(): void {
    const m = config.minimap;
    const px = Math.round(m.size * Math.min(2, window.devicePixelRatio || 1));
    if (px === this.px) return;
    this.px = px;
    this.canvas.width = this.canvas.height = px;
    this.canvas.style.width = this.canvas.style.height = `${m.size}px`;
  }

  /** Bake ground rows, nearest the viewer first, until this frame's budget is spent. */
  private bakeSome(view: MapView): void {
    const m = config.minimap;
    const { sampler: s, fields } = this.src;
    const W = this.w;
    const cell = this.cell;
    const here = (view.z - this.z0) / cell;
    const rows = (this.rows ??= Array.from({ length: this.h }, (_, j) => j).sort((a, b) => Math.abs(b - here) - Math.abs(a - here)));
    const data = this.groundImg.data;
    const L = normalize(m.light);
    const water = hexToSrgb(m.waterColor);
    const nrm: [number, number, number] = [0, 1, 0];
    const col: RGB = [0, 0, 0];
    const t0 = performance.now();
    while (rows.length && performance.now() - t0 < m.bakeBudgetMs) {
      const j = rows.pop()!;
      const z = this.z0 + (j + 0.5) * cell;
      for (let i = 0; i < W; i++) {
        const x = this.x0 + (i + 0.5) * cell;
        const h = s.height(x, z);
        this.heights[j * W + i] = h;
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
        const o = (j * W + i) * 4;
        data[o] = r * 255;
        data[o + 1] = g * 255;
        data[o + 2] = b * 255;
        data[o + 3] = 255;
      }
    }
    if (!rows.length) {
      this.drawContours();
      this.baked = true;
    }
    this.groundCtx.putImageData(this.groundImg, 0, 0);
  }

  /** Darken pixels where the height crosses a contour step (above water). */
  private drawContours(): void {
    const m = config.minimap;
    const W = this.w;
    const H = this.heights;
    const data = this.groundImg.data;
    const wl = this.src.sampler.waterLevel ?? -Infinity;
    const k = 1 - m.contourStrength;
    for (let j = 0; j < this.h - 1; j++) {
      for (let i = 0; i < W - 1; i++) {
        const h = H[j * W + i];
        if (h < wl) continue;
        const c = Math.floor(h / m.contourStep);
        if (c === Math.floor(H[j * W + i + 1] / m.contourStep) && c === Math.floor(H[(j + 1) * W + i] / m.contourStep)) continue;
        const o = (j * W + i) * 4;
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
    const k = m.treeScale / this.cell;
    const r = m.treeDot * m.treeScale;
    const [W, H] = [this.trees.width, this.trees.height];
    ctx.clearRect(0, 0, W, H);
    const draw = (rock: boolean) => {
      ctx.fillStyle = rock ? m.rockColor : m.treeColor;
      ctx.globalAlpha = rock ? 0.8 : 0.7;
      ctx.beginPath();
      this.src.vegetation.forEachInstance((x, z, isRock) => {
        if (isRock !== rock) return;
        const u = (x - this.x0) * k;
        const v = (z - this.z0) * k;
        if (u < -r || v < -r || u > W + r || v > H + r) return;
        ctx.moveTo(u + r, v);
        ctx.arc(u, v, r, 0, Math.PI * 2);
      });
      ctx.fill();
    };
    draw(false);
    draw(true);
    ctx.globalAlpha = 1;
  }

  /** The viewer, in the middle: arrow and view wedge. */
  private drawViewer(view: MapView, k: number, dpr: number): void {
    const m = config.minimap;
    const ctx = this.ctx;
    const u = this.px / 2;
    const v = this.px / 2;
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

  /** The bounds' edge (the barrier, or an activity's), dashed. */
  private drawBounds(toMap: (x: number, z: number) => [number, number], dpr: number): void {
    const area = this.src.fields.bounds;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = config.minimap.boundsColor;
    ctx.lineWidth = 1.5 * dpr;
    ctx.setLineDash([5 * dpr, 4 * dpr]);
    ctx.beginPath();
    area.forEach(([x, z], i) => {
      const [mx, my] = toMap(x, z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  /** 100 m scale bar, bottom left, and north. */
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
    ctx.font = `${10 * dpr}px ${getComputedStyle(document.documentElement).getPropertyValue('--font-tools')}`;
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
