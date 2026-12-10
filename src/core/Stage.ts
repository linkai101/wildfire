/**
 * The game's stage: renderer, scene, camera, sky, sun, post, art director
 * and the world built from a level. The game drives the camera and calls
 * `render` once a frame.
 */
import { NoToneMapping, PCFShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { config } from '../config';
import { ArtDirector } from '../art/ArtDirector';
import { Sun } from '../art/Lighting';
import { Post } from '../art/Post';
import { Sky } from '../art/Sky';
import { artUniforms } from '../art/uniforms';
import { World, type WorldOptions } from '../world/World';
import type { KitLibrary } from '../world/kit/KitLibrary';
import type { WorldLevel } from '../world/worldDoc';

export interface StageOptions extends WorldOptions {
  /** Art preset to start on (falls back to the level's default). */
  preset?: string | null;
  /** Biome override (?biome=). */
  biome?: string | null;
  /** Keep the drawing buffer for screenshots. */
  preserveDrawingBuffer?: boolean;
}

const _focus = new Vector3();
const _fwd = new Vector3();

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly sun = new Sun();
  readonly sky: Sky;
  readonly post: Post;
  readonly art: ArtDirector;
  readonly world: World;

  constructor(
    private container: HTMLElement,
    level: WorldLevel,
    kit: KitLibrary,
    opts: StageOptions,
  ) {
    const r = config.render;
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true, preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.camera = new PerspectiveCamera(r.fov, 1, r.near, r.far);
    this.sky = new Sky(r.far * 0.9);
    this.scene.add(this.sky.mesh, this.sun.light, this.sun.target);
    this.post = new Post(this.renderer, this.scene, this.camera, r.msaa, r.bloom);
    this.art = new ArtDirector(this.sun, this.post, opts.preset ?? level.defaultArtPreset);
    this.world = new World(this.scene, level, opts.biome, kit, this.renderer, opts);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio, config.render.maxPixelRatio) * config.render.renderScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Re-read cheap config values (render scale, FOV, far plane...). */
  syncConfig(): void {
    this.sun.applyShadowConfig();
    this.post.configure(config.render.msaa, config.render.bloom);
    this.world.syncConfig();
    this.camera.far = config.render.far;
    this.resize();
  }

  /** One frame: shader time and camera, sky and shadow follow, world LOD refresh, render. */
  render(dt: number, time: number): void {
    const cam = this.camera.position;
    artUniforms.uTime.value = time;
    artUniforms.uCamPos.value.copy(cam);
    this.sky.follow(this.camera);
    this.sun.follow(_focus.copy(cam));
    this.camera.getWorldDirection(_fwd);
    const hfov = 2 * Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect);
    this.world.update(cam, _fwd, hfov, (this.camera.fov * Math.PI) / 180, this.sun.shadowRect);
    this.renderer.info.reset();
    this.post.render(dt);
  }
}
