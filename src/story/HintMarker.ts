/**
 * A scene's hint in the world (src/story/hints.ts): a soft column of warm
 * light standing at the place, a ring of it on the ground, and motes
 * drifting along the way there. It breathes slowly, fades in when shown and
 * out as the player arrives. Tuning: config.story.hint.
 */
import { AdditiveBlending, DataTexture, DoubleSide, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, Sprite, SpriteMaterial, type Camera, type Scene } from 'three';
import { config } from '../config';
import { arriveFade, mote, moteCount, type SceneHint } from './hints';
import { PathTrack } from './pathProgress';

/** A soft-edged texture: `alpha(u, v)` over u, v in 0..1. */
function texture(w: number, h: number, alpha: (u: number, v: number) => number): DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set([255, 255, 255, Math.round(255 * Math.max(0, Math.min(1, alpha((x + 0.5) / w, (y + 0.5) / h))))], (y * w + x) * 4);
  const t = new DataTexture(data, w, h);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class HintMarker {
  private group = new Group();
  private beam: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private ring: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private motes: Sprite[] = [];
  private moteMat: SpriteMaterial;
  private hint: SceneHint | null = null;
  private route: PathTrack | null = null;
  private routeY: number[] = [];
  private y = 0;
  private shown = 0;
  private t = 0;

  constructor(scene: Scene) {
    const add = { transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, side: DoubleSide } as const;
    // Brightest at the foot, thinning upward; soft either side.
    const beamTex = texture(32, 64, (u, v) => Math.exp(-(((u - 0.5) / 0.2) ** 2)) * smooth(0, 0.06, v) * (1 - v) ** 1.6);
    this.beam = new Mesh(new PlaneGeometry(1, 1).translate(0, 0.5, 0), new MeshBasicMaterial({ map: beamTex, ...add }));
    const ringTex = texture(64, 64, (u, v) => {
      const d = Math.hypot(u - 0.5, v - 0.5) * 2;
      return Math.exp(-(((d - 0.72) / 0.14) ** 2)) + 0.35 * (1 - smooth(0, 0.8, d));
    });
    this.ring = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: ringTex, ...add }));
    this.moteMat = new SpriteMaterial({ map: texture(16, 16, (u, v) => (1 - Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2)) ** 2), ...add });
    this.beam.renderOrder = this.ring.renderOrder = 5;
    this.group.add(this.beam, this.ring);
    this.group.name = 'story_hint';
    this.group.visible = false;
    scene.add(this.group);
  }

  /** Show a hint (`ground` gives the height at x, z), or none. */
  set(h: SceneHint | null, ground: (x: number, z: number) => number): void {
    this.hint = h && h.kind === 'walk' ? h : null;
    this.shown = 0;
    for (const m of this.motes) {
      m.removeFromParent();
      m.material.dispose();
    }
    this.motes = [];
    this.route = null;
    if (!this.hint) return;
    const [x, up, z] = this.hint.at;
    this.y = ground(x, z) + up;
    const c = config.story.hint;
    if (this.hint.route && this.hint.route.length > 1) {
      this.route = new PathTrack(this.hint.route);
      this.routeY = this.route.points.map(([px, pz]) => ground(px, pz));
      const n = moteCount(this.route.length, c.motes.spacing, c.motes.max);
      for (let i = 0; i < n; i++) {
        const s = new Sprite(this.moteMat.clone());
        s.renderOrder = 5;
        this.motes.push(s);
        this.group.add(s);
      }
    }
  }

  /** Each frame (dt real seconds). */
  update(dt: number, camera: Camera, paused: boolean): void {
    const h = this.hint;
    this.group.visible = !!h;
    if (!h) return;
    const c = config.story.hint, b = c.beacon, m = c.motes;
    if (!paused) {
      this.t += dt;
      this.shown = Math.min(1, this.shown + dt / c.fadeIn);
    }
    const [x, , z] = h.at;
    const cam = camera.position;
    const away = Math.hypot(cam.x - x, cam.z - z);
    const fade = this.shown * arriveFade(away, c.near, c.fade);
    const breathe = 1 - b.pulse * (0.5 + 0.5 * Math.sin(this.t * b.pulseRate * Math.PI * 2));
    const color = c.color;
    this.beam.position.set(x, this.y, z);
    this.beam.scale.set(b.width, b.height, 1);
    // Turned to face the camera about the vertical.
    this.beam.rotation.y = Math.atan2(cam.x - x, cam.z - z);
    this.beam.material.color.set(color);
    this.beam.material.opacity = b.opacity * fade * breathe;
    this.ring.position.set(x, this.y + 0.06, z);
    this.ring.scale.setScalar(b.ring * 2);
    this.ring.material.color.set(color);
    this.ring.material.opacity = b.ringOpacity * fade * breathe;
    const r = this.route;
    if (!r) return;
    this.motes.forEach((sprite, i) => {
      const at = mote(i, this.t, r.length, r.length / this.motes.length, m.speed, m.ends);
      const p = r.at(at.s);
      const k = Math.min(r.points.length - 1, Math.round((at.s / r.length) * (r.points.length - 1)));
      const bob = Math.sin(this.t * 1.7 + i * 2.3) * m.bob;
      sprite.position.set(p.x, this.routeY[k] + m.height + bob, p.z);
      sprite.scale.setScalar(m.size);
      const mat = sprite.material;
      mat.color.set(color);
      const eye = smooth(m.camera * 0.4, m.camera, sprite.position.distanceTo(cam));
      mat.opacity = m.opacity * at.alpha * eye * fade * (0.75 + 0.25 * Math.sin(this.t * 3.1 + i));
    });
  }

  dispose(): void {
    this.set(null, () => 0);
    this.group.removeFromParent();
    for (const mesh of [this.beam, this.ring]) {
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    this.moteMat.map?.dispose();
    this.moteMat.dispose();
  }
}
