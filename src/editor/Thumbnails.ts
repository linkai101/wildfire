/**
 * Thumbnails for the Add menu: each kit model or procedural prop is drawn
 * once, from a three-quarter view, into a small render target with the game's
 * renderer, then kept as a data URL. They render lazily, a few per frame
 * (config.editor.thumbsPerFrame), the first time the menu asks.
 *
 * Plain Lambert materials (kit texture, tint and baked AO, or the prop's
 * vertex colours) under a fixed light: the stylised material depends on the
 * live camera, fog and sun, and a thumbnail should not.
 */
import {
  Box3, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshLambertMaterial, PerspectiveCamera, Scene, Sphere,
  SRGBColorSpace, Vector3, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { config } from '../config';
import { linearChannelToSrgb, srgbChannelToLinear } from '../art/color';
import type { KitLibrary } from '../world/kit/KitLibrary';
import { kitCutouts, styleKey } from '../world/kit/manifest';
import { propTypes } from '../world/PropRegistry';
import { townAtlas } from '../world/town/TownModels';
import type { LinearPalette } from '../world/fields';

/** What to draw: a kit model or a procedural prop type. */
export type ThumbSource = { kit: string } | { prop: string; params?: Record<string, unknown> };

const VIEW_YAW = 0.7;
const VIEW_PITCH = 0.32;
const FOV = 30;

export class Thumbnails {
  private cache = new Map<string, string | null>();
  private waiting = new Map<string, { src: ThumbSource; done: ((url: string | null) => void)[] }>();
  private target: WebGLRenderTarget;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.01, 1000);
  private mats = new Map<string, MeshLambertMaterial>();
  private textures = new Map<string, Texture>();
  private canvas = document.createElement('canvas');

  constructor(
    private renderer: WebGLRenderer,
    private kit: KitLibrary,
    private pal: () => LinearPalette,
  ) {
    const n = config.editor.thumbSize;
    this.target = new WebGLRenderTarget(n, n, { samples: 4 });
    this.target.texture.colorSpace = SRGBColorSpace;
    this.canvas.width = this.canvas.height = n;
    const sun = new DirectionalLight('#fff1dc', 2.4);
    sun.position.set(-3, 5, 4);
    this.scene.add(new HemisphereLight('#f2e3c8', '#5a6470', 1.4), sun);
  }

  /** The thumbnail as a data URL, or null if the source cannot be drawn. */
  get(src: ThumbSource): Promise<string | null> {
    const key = keyOf(src);
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key)!);
    return new Promise((resolve) => {
      const w = this.waiting.get(key);
      if (w) w.done.push(resolve);
      else this.waiting.set(key, { src, done: [resolve] });
    });
  }

  /** Render a few queued thumbnails (once a frame). */
  pump(): void {
    let n = config.editor.thumbsPerFrame;
    for (const [key, w] of this.waiting) {
      if (n-- <= 0) break;
      this.waiting.delete(key);
      let url: string | null = null;
      try {
        url = this.render(w.src);
      } catch (e) {
        console.warn(`Thumbnail ${key} failed`, e);
      }
      this.cache.set(key, url);
      w.done.forEach((d) => d(url));
    }
  }

  private render(src: ThumbSource): string | null {
    const obj = this.build(src);
    if (!obj) return null;
    this.scene.add(obj);
    const s = new Box3().setFromObject(obj).getBoundingSphere(new Sphere());
    const dist = s.radius / Math.sin(((FOV / 2) * Math.PI) / 180) * 1.05;
    const dir = new Vector3(Math.sin(VIEW_YAW) * Math.cos(VIEW_PITCH), Math.sin(VIEW_PITCH), Math.cos(VIEW_YAW) * Math.cos(VIEW_PITCH));
    this.camera.position.copy(s.center).addScaledVector(dir, dist);
    this.camera.near = dist / 100;
    this.camera.far = dist * 4;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(s.center);

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevColor = r.getClearColor(new Color());
    const prevAlpha = r.getClearAlpha();
    const prevShadows = r.shadowMap.enabled;
    r.shadowMap.enabled = false;
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.camera);
    const n = config.editor.thumbSize;
    const px = new Uint8Array(n * n * 4);
    r.readRenderTargetPixels(this.target, 0, 0, n, n, px);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevColor, prevAlpha);
    r.shadowMap.enabled = prevShadows;
    this.scene.remove(obj);
    obj.traverse((o) => {
      if (o instanceof Mesh && o.userData.ownsGeometry) (o.geometry as BufferGeometry).dispose();
    });

    // Rows come back bottom-up.
    const ctx = this.canvas.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++) img.data.set(px.subarray((n - 1 - y) * n * 4, (n - y) * n * 4), y * n * 4);
    ctx.putImageData(img, 0, 0);
    return this.canvas.toDataURL('image/png');
  }

  private build(src: ThumbSource): Group | null {
    const g = new Group();
    if ('kit' in src) {
      const model = this.kit.models.get(src.kit);
      if (!model) return null;
      for (const part of model.parts) g.add(new Mesh(part.geometry, this.kitMaterial(src.kit, part.material)));
      return g;
    }
    const def = propTypes[src.prop];
    if (!def) return null;
    const geo = def.build(this.pal(), src.params ?? {});
    const atlas = geo.getAttribute('uv') ? townAtlas() : null;
    const mat = atlas ? this.material('town-atlas', () => new MeshLambertMaterial({ vertexColors: true, map: atlas, alphaTest: config.town.atlasAlphaTest })) : this.material('vertex', () => new MeshLambertMaterial({ vertexColors: true }));
    const mesh = new Mesh(geo, mat);
    mesh.userData.ownsGeometry = true;
    g.add(mesh);
    return g;
  }

  /** Kit look: the style tint over baked AO, with the texture for colour or just its cut-out shape. */
  private kitMaterial(model: string, kitMaterial: string): MeshLambertMaterial {
    const style = styleKey(model, kitMaterial);
    return this.material(`kit:${style}:${kitMaterial}`, () => {
      const look = config.kit.materials[style] ?? { tint: '#FFFFFF', mapColor: 1 };
      const map = this.kit.textures.get(kitMaterial) ?? null;
      const cutout = kitCutouts.has(kitMaterial);
      const m = new MeshLambertMaterial({ vertexColors: true, color: look.tint });
      if (cutout || style === 'Grass') m.side = DoubleSide;
      if (map) {
        m.map = this.withMapColor(map, look.mapColor);
        m.alphaTest = cutout ? config.kit.alphaTest : 0;
      }
      return m;
    });
  }

  /**
   * The texture as the game shows it: its colour mixed toward white by
   * `1 - mapColor` (the stylised material's `mix(1, tex, uMapColor)`), alpha kept.
   * mapColor 0 leaves only the cut-out shape for the tint to fill.
   */
  private withMapColor(tex: Texture, mapColor: number): Texture {
    const key = `${tex.uuid}|${mapColor}`;
    let out = this.textures.get(key);
    if (out) return out;
    const img = tex.image as CanvasImageSource & { width: number; height: number };
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
      for (let j = 0; j < 3; j++) {
        const lin = srgbChannelToLinear(d[i + j] / 255);
        d[i + j] = linearChannelToSrgb(1 + (lin - 1) * mapColor) * 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    out = new CanvasTexture(c);
    out.flipY = tex.flipY;
    out.colorSpace = SRGBColorSpace;
    this.textures.set(key, out);
    return out;
  }

  private material(key: string, make: () => MeshLambertMaterial): MeshLambertMaterial {
    let m = this.mats.get(key);
    if (!m) this.mats.set(key, (m = make()));
    return m;
  }
}

function keyOf(src: ThumbSource): string {
  return 'kit' in src ? `kit:${src.kit}` : `prop:${src.prop}:${JSON.stringify(src.params ?? {})}`;
}
