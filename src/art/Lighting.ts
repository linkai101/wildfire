/**
 * One low warm directional sun with a single shadow map that follows the
 * camera, snapped to shadow texels so it does not shimmer. Ambient/hemisphere
 * light is computed in StylisedMaterial from preset uniforms.
 */
import { DirectionalLight, Object3D, Vector3 } from 'three';
import { config } from '../config';
import type { ShadowRect } from '../world/vegLod';

/**
 * Objects on this layer (and not layer 0) are drawn only into the shadow
 * map: cheap stand-ins that cast shadows for detailed meshes drawn without.
 */
export const SHADOW_ONLY_LAYER = 1;

const _r = new Vector3();
const _u = new Vector3();
const _f = new Vector3();
const _up = new Vector3(0, 1, 0);
const _focus = new Vector3();

export class Sun {
  readonly light: DirectionalLight;
  readonly target = new Object3D();
  readonly direction = new Vector3(0, 1, 0);
  /** Current shadow frustum footprint (updated by follow). */
  readonly shadowRect: ShadowRect = { cx: 0, cy: 0, cz: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 0, uz: 1, half: 1 };

  constructor() {
    this.light = new DirectionalLight(0xffffff, 1);
    this.light.target = this.target;
    this.light.castShadow = true;
    this.light.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);
    this.applyShadowConfig();
  }

  applyShadowConfig(): void {
    const s = config.shadow;
    const sh = this.light.shadow;
    if (sh.mapSize.x !== s.mapSize) {
      sh.mapSize.set(s.mapSize, s.mapSize);
      sh.map?.dispose();
      sh.map = null;
    }
    const cam = sh.camera;
    cam.left = -s.radius;
    cam.right = s.radius;
    cam.top = s.radius;
    cam.bottom = -s.radius;
    cam.near = 1;
    cam.far = s.distance * 2;
    cam.updateProjectionMatrix();
    sh.bias = s.bias;
    sh.normalBias = s.normalBias;
    sh.radius = s.softness;
  }

  /** Centre the shadow frustum on `focus`, snapped to whole shadow texels. */
  follow(focus: Vector3): void {
    const s = config.shadow;
    _f.copy(this.direction).negate();
    _r.crossVectors(_f, _up);
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
    _r.normalize();
    _u.crossVectors(_r, _f).normalize();
    const texel = (2 * s.radius) / s.mapSize;
    const a = Math.round(focus.dot(_r) / texel) * texel;
    const b = Math.round(focus.dot(_u) / texel) * texel;
    const c = focus.dot(_f);
    _focus.copy(_r).multiplyScalar(a).addScaledVector(_u, b).addScaledVector(_f, c);
    this.target.position.copy(_focus);
    this.light.position.copy(_focus).addScaledVector(this.direction, s.distance);
    this.target.updateMatrixWorld();
    const sr = this.shadowRect;
    sr.cx = _focus.x;
    sr.cy = _focus.y;
    sr.cz = _focus.z;
    sr.rx = _r.x;
    sr.ry = _r.y;
    sr.rz = _r.z;
    sr.ux = _u.x;
    sr.uy = _u.y;
    sr.uz = _u.z;
    sr.half = s.radius;
  }
}
