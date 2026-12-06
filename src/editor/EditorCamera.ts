/**
 * A Unity-style scene camera on top of CameraRig's free mode. The camera
 * looks at a pivot `distance` metres ahead:
 *  - orbit (Alt + left-drag) turns around the pivot
 *  - pan (middle-drag, or left-drag with the hand tool) slides the pivot and camera
 *  - zoom (wheel, Alt + right-drag) changes the distance, within config.editor.zoomMin..zoomMax
 *  - fly (right-drag + WASD, done by CameraRig) moves the camera; the pivot rides along
 *  - frame (F) moves the pivot to an object and fits the distance to its size
 * The camera stays above the ground, below a height limit and near the
 * playable area.
 */
import { Vector3 } from 'three';
import { config } from '../config';
import type { CameraRig } from '../player/CameraRig';

const DEG = Math.PI / 180;
const _fwd = new Vector3();
const _right = new Vector3();
const _up = new Vector3();

interface Tween {
  from: { pivot: Vector3; distance: number };
  to: { pivot: Vector3; distance: number };
  t: number;
}

export class EditorCamera {
  readonly pivot = new Vector3();
  distance = 30;
  private tween: Tween | null = null;

  constructor(
    private rig: CameraRig,
    private ground: (x: number, z: number) => number,
    private halfSize: number,
    /** Centre of the bounds square. */
    private center: [number, number] = [0, 0],
  ) {}

  /** Look at `pivot` from `distance` away, with the given yaw and pitch. */
  set(pivot: Vector3, distance: number, yaw: number, pitch: number): void {
    const f = this.rig.free;
    this.rig.setFreePose(f.pos.x, f.pos.y, f.pos.z, yaw, pitch);
    this.pivot.copy(pivot);
    this.distance = clampZoom(distance);
    this.applyPose();
  }

  orbit(dxPx: number, dyPx: number): void {
    this.tween = null;
    const f = this.rig.free;
    const k = config.editor.orbitPerPixel;
    f.yaw -= dxPx * k;
    f.pitch = Math.max(-89 * DEG, Math.min(89 * DEG, f.pitch - dyPx * k));
    this.applyPose();
  }

  /** Slide by screen pixels: the point under the cursor stays under it at the pivot's depth. */
  pan(dxPx: number, dyPx: number, viewportHeight: number, fovDeg: number): void {
    this.tween = null;
    const perPx = (2 * this.distance * Math.tan((fovDeg * DEG) / 2)) / Math.max(1, viewportHeight);
    this.basis();
    this.pivot.addScaledVector(_right, -dxPx * perPx).addScaledVector(_up, dyPx * perPx);
    this.applyPose();
  }

  /** Zoom by a factor of the distance (positive = in). */
  zoom(amount: number): void {
    this.tween = null;
    this.distance = clampZoom(this.distance * Math.exp(-amount));
    this.applyPose();
  }

  /** Smoothly bring an object (centre, bounding radius) into view, keeping the view angle. */
  frame(center: Vector3, radius: number): void {
    this.animateTo(center, radius * config.editor.focusDistance);
  }

  /** Smoothly move the pivot to a point, keeping distance and angle (minimap click). */
  lookAt(point: Vector3): void {
    this.animateTo(point, this.distance);
  }

  /** Call after CameraRig.update: follow flying, run tweens, keep the camera in bounds. */
  update(dt: number, flying: boolean): void {
    const f = this.rig.free;
    if (flying) {
      this.tween = null;
      this.basis();
      this.pivot.copy(f.pos).addScaledVector(_fwd, this.distance);
    } else if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / config.editor.focusSeconds);
      const k = tw.t * tw.t * (3 - 2 * tw.t);
      this.pivot.lerpVectors(tw.from.pivot, tw.to.pivot, k);
      this.distance = tw.from.distance + (tw.to.distance - tw.from.distance) * k;
      if (tw.t >= 1) this.tween = null;
      this.applyPose();
    }
    this.constrain();
  }

  private animateTo(pivot: Vector3, distance: number): void {
    this.tween = { from: { pivot: this.pivot.clone(), distance: this.distance }, to: { pivot: pivot.clone(), distance: clampZoom(distance) }, t: 0 };
  }

  /** Camera position from pivot, distance and angles. */
  private applyPose(): void {
    this.basis();
    this.rig.free.pos.copy(this.pivot).addScaledVector(_fwd, -this.distance);
  }

  /** Clamp the camera into bounds; if it moved, the pivot moves with it. */
  private constrain(): void {
    const c = config.editor;
    const p = this.rig.free.pos;
    const lim = this.halfSize + c.boundsMargin;
    const [cx, cz] = this.center;
    const x = Math.max(cx - lim, Math.min(cx + lim, p.x));
    const z = Math.max(cz - lim, Math.min(cz + lim, p.z));
    const g = this.ground(x, z);
    const y = Math.max(g + c.groundClearance, Math.min(g + c.maxHeight, p.y));
    if (x === p.x && y === p.y && z === p.z) return;
    this.pivot.x += x - p.x;
    this.pivot.y += y - p.y;
    this.pivot.z += z - p.z;
    p.set(x, y, z);
  }

  private basis(): void {
    const { yaw, pitch } = this.rig.free;
    _fwd.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _up.crossVectors(_right, _fwd);
  }
}

function clampZoom(d: number): number {
  return Math.max(config.editor.zoomMin, Math.min(config.editor.zoomMax, d));
}
