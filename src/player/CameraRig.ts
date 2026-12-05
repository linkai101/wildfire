/**
 * Owns the camera. Modes:
 *  - player: eyes on the interpolated capsule, with head-bob, step roll,
 *    strafe roll, breathing sway, landing dip and a sprint FOV kick
 *  - free: debug free-fly camera (also used for screenshots)
 *  - cinematic: pose driven by the director (M3)
 * Switching modes always blends; it never snaps.
 */
import { Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { config } from '../config';
import type { Input } from '../core/Input';
import type { PlayerController } from './PlayerController';
import { approach, landingDip } from './movement';

export type CameraMode = 'player' | 'free' | 'cinematic';

interface Pose {
  pos: Vector3;
  quat: Quaternion;
  fov: number;
}

const DEG = Math.PI / 180;
const _e = new Euler(0, 0, 0, 'YXZ');
const _v = new Vector3();
const _fwd = new Vector3();
const _right = new Vector3();

export class CameraRig {
  mode: CameraMode = 'player';
  /** Free-fly pose. */
  readonly free = { pos: new Vector3(), yaw: 0, pitch: 0 };
  /** Multiplies the free-fly speed (the editor's right-drag + wheel). */
  freeSpeedScale = 1;
  /** Cinematic pose, written by the director. */
  readonly cinematic: Pose = { pos: new Vector3(), quat: new Quaternion(), fov: 60 };
  private blend: { from: Pose; t: number; dur: number } | null = null;
  private time = 0;
  private dip = 0;
  private dipVel = 0;
  private roll = 0;
  private fov: number;
  private target: Pose = { pos: new Vector3(), quat: new Quaternion(), fov: 70 };

  constructor(
    readonly camera: PerspectiveCamera,
    private input: Input,
    private player: PlayerController | null,
  ) {
    this.fov = config.render.fov;
  }

  setPlayer(p: PlayerController): void {
    this.player = p;
  }

  /** Switch mode with a blend from the current camera pose. */
  setMode(mode: CameraMode, blendSeconds = config.feel.modeBlend): void {
    if (mode === this.mode) return;
    if (mode === 'free') {
      this.free.pos.copy(this.camera.position);
      _e.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.free.yaw = _e.y;
      this.free.pitch = _e.x;
    }
    this.blend = blendSeconds > 0 ? { from: { pos: this.camera.position.clone(), quat: this.camera.quaternion.clone(), fov: this.camera.fov }, t: 0, dur: blendSeconds } : null;
    this.mode = mode;
  }

  /** Called when the player lands hard enough to feel it. */
  onLanded(speed: number): void {
    // A critically damped spring kicked with v0 peaks at v0 / (k e): solve for the wanted depth.
    this.dipVel -= landingDip(speed, config.feel) * config.feel.landingSpring * Math.E;
  }

  /** Render-rate update. `alpha` interpolates between the last two physics steps. */
  update(dt: number, alpha: number): void {
    this.time += dt;
    const look = this.input.consumeLook();
    const limit = config.look.pitchLimitDeg * DEG;
    if (this.mode === 'player' && this.player) {
      this.player.yaw += look.yaw;
      this.player.pitch = Math.max(-limit, Math.min(limit, this.player.pitch + look.pitch));
      this.playerPose(dt, alpha, this.target);
    } else if (this.mode === 'free') {
      this.free.yaw += look.yaw;
      this.free.pitch = Math.max(-limit, Math.min(limit, this.free.pitch + look.pitch));
      this.freePose(dt, this.target);
    } else {
      this.target.pos.copy(this.cinematic.pos);
      this.target.quat.copy(this.cinematic.quat);
      this.target.fov = this.cinematic.fov;
    }

    if (this.blend) {
      const b = this.blend;
      b.t = Math.min(1, b.t + dt / b.dur);
      const k = b.t * b.t * (3 - 2 * b.t);
      this.camera.position.lerpVectors(b.from.pos, this.target.pos, k);
      this.camera.quaternion.slerpQuaternions(b.from.quat, this.target.quat, k);
      this.camera.fov = b.from.fov + (this.target.fov - b.from.fov) * k;
      if (b.t >= 1) this.blend = null;
    } else {
      this.camera.position.copy(this.target.pos);
      this.camera.quaternion.copy(this.target.quat);
      this.camera.fov = this.target.fov;
    }
    this.camera.updateProjectionMatrix();
  }

  private playerPose(dt: number, alpha: number, out: Pose): void {
    const p = this.player!;
    const f = config.feel;
    out.pos.lerpVectors(p.prev, p.curr, alpha);
    out.pos.y += p.eyeOffset;

    // Head-bob scales with real speed; nothing when standing still.
    const walk = config.player.walkSpeed;
    const amp = f.headBob && p.grounded ? Math.min(f.bobSpeedCap, p.speed / walk) * (1 + (f.bobSprintScale - 1) * p.sprintT) : 0;
    const phase = p.stridePhase;
    const bobY = f.bobVertical * amp * (Math.abs(Math.sin(phase)) * 2 - 1);
    const bobX = f.bobLateral * amp * Math.sin(phase);

    // Landing dip: critically damped spring back to zero.
    const k = f.landingSpring;
    this.dipVel += (-k * k * this.dip - 2 * k * this.dipVel) * dt;
    this.dip += this.dipVel * dt;

    // Breathing: slow pitch sway, strongest when still.
    const still = 1 - Math.min(1, p.speed / walk) * 0.7;
    const breath = Math.sin(this.time * Math.PI * 2 * f.breathRate) * f.breathPitchDeg * DEG * still;

    // Roll: lean into strafes, tiny sway per step.
    const rollTarget = (-p.lateral / walk) * f.strafeRollDeg * DEG + Math.sin(phase) * f.stepRollDeg * DEG * amp;
    this.roll += (rollTarget - this.roll) * approach(dt, 0.15);

    _e.set(p.pitch + breath, p.yaw, this.roll, 'YXZ');
    out.quat.setFromEuler(_e);
    _right.set(1, 0, 0).applyQuaternion(out.quat);
    out.pos.addScaledVector(_right, bobX);
    out.pos.y += bobY + this.dip;

    const fovTarget = config.render.fov + f.sprintFovKick * p.sprintT * Math.min(1, p.speed / config.player.sprintSpeed);
    this.fov += (fovTarget - this.fov) * approach(dt, f.fovSmoothing);
    out.fov = this.fov;
  }

  private freePose(dt: number, out: Pose): void {
    const fr = this.free;
    _fwd.set(-Math.sin(fr.yaw) * Math.cos(fr.pitch), Math.sin(fr.pitch), -Math.cos(fr.yaw) * Math.cos(fr.pitch));
    _right.set(Math.cos(fr.yaw), 0, -Math.sin(fr.yaw));
    const m = this.input.moveAxis();
    _v.set(0, 0, 0).addScaledVector(_fwd, m.y).addScaledVector(_right, m.x);
    if (this.input.down('ascend')) _v.y += 1;
    if (this.input.down('descend')) _v.y -= 1;
    if (_v.lengthSq() > 0) {
      const fast = this.input.down('sprint') ? config.freeCam.fastMultiplier : 1;
      fr.pos.addScaledVector(_v.normalize(), config.freeCam.speed * fast * this.freeSpeedScale * dt);
    }
    out.pos.copy(fr.pos);
    _e.set(fr.pitch, fr.yaw, 0, 'YXZ');
    out.quat.setFromEuler(_e);
    out.fov = config.render.fov;
  }

  /** Place the free camera directly (shots, scouting). */
  setFreePose(x: number, y: number, z: number, yaw: number, pitch: number): void {
    this.free.pos.set(x, y, z);
    this.free.yaw = yaw;
    this.free.pitch = pitch;
    this.mode = 'free';
    this.blend = null;
  }
}
