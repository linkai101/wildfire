/**
 * Owns the camera. Modes:
 *  - player: eyes on the interpolated capsule, with head-bob, step roll,
 *    strafe roll, breathing sway, landing dip and a sprint FOV kick
 *  - free: debug free-fly camera (also used for screenshots)
 *  - vehicle: third person behind a vehicle being driven; the mouse moves
 *    the camera round it, and it swings back behind after a while
 *  - cinematic: pose driven by the director (M3)
 * Switching modes always blends; it never snaps.
 */
import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { config } from '../config';
import type { Input } from '../core/Input';
import type { PlayerController } from './PlayerController';
import { approach, headBob, landingDip } from './movement';

const NO_BOB = { y: 0, x: 0, sway: 0, pitch: 0 };

export type CameraMode = 'player' | 'free' | 'vehicle' | 'cinematic';

/** What the vehicle camera follows, as drawn this frame. */
export interface FollowTarget {
  x: number;
  y: number;
  z: number;
  /** Heading (radians, 0 = +Z). */
  yaw: number;
  /** Signed speed (m/s): it swings back behind only while moving. */
  speed: number;
}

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
const _pivot = new Vector3();
const _up = new Vector3(0, 1, 0);
const _look = new Matrix4();

export class CameraRig {
  mode: CameraMode = 'player';
  /** Free-fly pose. */
  readonly free = { pos: new Vector3(), yaw: 0, pitch: 0 };
  /** The free camera follows the mouse and the movement keys; off, something else (the scene editor) moves it. */
  freeControls = true;
  /** Cinematic pose, written by the director. */
  readonly cinematic: Pose = { pos: new Vector3(), quat: new Quaternion(), fov: 60 };
  private blend: { from: Pose; t: number; dur: number } | null = null;
  private time = 0;
  private dip = 0;
  private dipVel = 0;
  private roll = 0;
  private fov: number;
  private target: Pose = { pos: new Vector3(), quat: new Quaternion(), fov: 70 };
  /** Vehicle camera: what it follows, the ground under it, and its orbit. */
  private follow: (() => FollowTarget | null) | null = null;
  private groundAt: ((x: number, z: number) => number) | null = null;
  private orbit = { yaw: 0, pitch: 0, heading: 0, idle: 0 };
  /**
   * A guided view (a scene pointing the eyes at what is to be looked at): the
   * view settles on this yaw and pitch; the mouse can look a little way off it
   * (`story.view`), and the view drifts back when the mouse rests. Null: free look.
   */
  viewGuide: { yaw: number; pitch: number } | null = null;
  /** The player's eyes held where they are (the start of a scene): the mouse does nothing. */
  lookHeld = false;
  private guided = { on: false, yaw: 0, pitch: 0, offYaw: 0, offPitch: 0, idle: 0 };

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

  /** Follow a vehicle from behind (third person), blending in from the current pose. */
  followVehicle(target: () => FollowTarget | null, groundAt: (x: number, z: number) => number): void {
    this.follow = target;
    this.groundAt = groundAt;
    const t = target();
    this.orbit = { yaw: 0, pitch: config.vehicles.driving.camera.pitch, heading: t?.yaw ?? 0, idle: 0 };
    this.setMode('vehicle');
  }

  /** The way the camera faces now (radians, 0 = -Z, as the player's yaw). */
  get viewYaw(): number {
    _e.setFromQuaternion(this.camera.quaternion, 'YXZ');
    return _e.y;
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
    if (this.lookHeld && this.mode === 'player') look.yaw = look.pitch = 0;
    const limit = config.look.pitchLimitDeg * DEG;
    if (this.mode === 'player' && this.player) {
      if (this.viewGuide) this.guideView(dt, look, limit);
      else {
        this.guided.on = false;
        this.player.yaw += look.yaw;
        this.player.pitch = Math.max(-limit, Math.min(limit, this.player.pitch + look.pitch));
      }
      this.playerPose(dt, alpha, this.target);
    } else if (this.mode === 'free') {
      if (this.freeControls) {
        this.free.yaw += look.yaw;
        this.free.pitch = Math.max(-limit, Math.min(limit, this.free.pitch + look.pitch));
      }
      this.freePose(dt, this.target);
    } else if (this.mode === 'vehicle') {
      this.vehiclePose(dt, look, this.target);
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

  private guideView(dt: number, look: { yaw: number; pitch: number }, limit: number): void {
    const p = this.player!, g = this.guided, v = config.story.view, to = this.viewGuide!;
    if (!g.on) Object.assign(g, { on: true, yaw: p.yaw, pitch: p.pitch, offYaw: 0, offPitch: 0, idle: 0 });
    // Settle on the guide (the shorter way round).
    const k = approach(dt, v.settle);
    g.yaw += Math.atan2(Math.sin(to.yaw - g.yaw), Math.cos(to.yaw - g.yaw)) * k;
    g.pitch += (to.pitch - g.pitch) * k;
    // The mouse looks off it, softly limited; at rest, the view drifts back.
    const moved = Math.abs(look.yaw) + Math.abs(look.pitch) > 1e-5;
    g.idle = moved ? 0 : g.idle + dt;
    g.offYaw = Math.max(-2 * v.yaw, Math.min(2 * v.yaw, g.offYaw + look.yaw));
    g.offPitch = Math.max(-2 * v.pitch, Math.min(2 * v.pitch, g.offPitch + look.pitch));
    if (g.idle > v.returnDelay) {
      const r = approach(dt, v.return);
      g.offYaw -= g.offYaw * r;
      g.offPitch -= g.offPitch * r;
    }
    p.yaw = g.yaw + v.yaw * Math.tanh(g.offYaw / v.yaw);
    p.pitch = Math.max(-limit, Math.min(limit, g.pitch + v.pitch * Math.tanh(g.offPitch / v.pitch)));
  }

  private playerPose(dt: number, alpha: number, out: Pose): void {
    const p = this.player!;
    const f = config.feel;
    out.pos.lerpVectors(p.prev, p.curr, alpha);
    out.pos.y += p.eyeOffset;

    // Head-bob locked to the footsteps; fading out below a walk, nothing standing still.
    const walk = config.player.walkSpeed;
    const bob = f.headBob && p.grounded ? headBob(p.stridePhase, p.speed, p.sprintT, walk, f) : NO_BOB;
    const bobY = bob.y;
    const bobX = bob.x;

    // Landing dip: critically damped spring back to zero.
    const k = f.landingSpring;
    this.dipVel += (-k * k * this.dip - 2 * k * this.dipVel) * dt;
    this.dip += this.dipVel * dt;

    // Breathing: slow pitch sway, strongest when still.
    const still = 1 - Math.min(1, p.speed / walk) * 0.7;
    const breath = Math.sin(this.time * Math.PI * 2 * f.breathRate) * f.breathPitchDeg * DEG * still;

    // Roll: lean into strafes, tiny sway per step.
    const rollTarget = (-p.lateral / walk) * f.strafeRollDeg * DEG + bob.sway * f.stepRollDeg * DEG;
    this.roll += (rollTarget - this.roll) * approach(dt, 0.15);

    _e.set(p.pitch + breath + bob.pitch, p.yaw, this.roll, 'YXZ');
    out.quat.setFromEuler(_e);
    _right.set(1, 0, 0).applyQuaternion(out.quat);
    out.pos.addScaledVector(_right, bobX);
    out.pos.y += bobY + this.dip;

    const fovTarget = config.render.fov + f.sprintFovKick * p.sprintT * Math.min(1, p.speed / config.player.sprintSpeed);
    this.fov += (fovTarget - this.fov) * approach(dt, f.fovSmoothing);
    out.fov = this.fov;
  }

  private vehiclePose(dt: number, look: { yaw: number; pitch: number }, out: Pose): void {
    const t = this.follow?.();
    if (!t) return;
    const c = config.vehicles.driving.camera;
    const o = this.orbit;
    // The mouse moves the camera round; looking up brings it lower.
    o.yaw += look.yaw;
    o.pitch = Math.max(c.minPitch, Math.min(c.maxPitch, o.pitch - look.pitch));
    const moved = Math.abs(look.yaw) + Math.abs(look.pitch) > 1e-5;
    o.idle = moved ? 0 : o.idle + dt;
    o.yaw = Math.atan2(Math.sin(o.yaw), Math.cos(o.yaw));
    if (o.idle > c.recenterDelay && Math.abs(t.speed) > 1) {
      const k = approach(dt, 1 / c.recenter);
      o.yaw -= o.yaw * k;
      o.pitch += (c.pitch - o.pitch) * k;
    }
    // Follow the heading with a little lag (along the shorter way round).
    const d = Math.atan2(Math.sin(t.yaw - o.heading), Math.cos(t.yaw - o.heading));
    o.heading += d * approach(dt, 1 / c.follow);

    const yaw = o.heading + o.yaw;
    _pivot.set(t.x, t.y + c.height, t.z);
    const flat = c.distance * Math.cos(o.pitch);
    out.pos.set(t.x - Math.sin(yaw) * flat, _pivot.y + c.distance * Math.sin(o.pitch), t.z - Math.cos(yaw) * flat);
    if (this.groundAt) out.pos.y = Math.max(out.pos.y, this.groundAt(out.pos.x, out.pos.z) + c.groundClear);
    _look.lookAt(out.pos, _pivot, _up);
    out.quat.setFromRotationMatrix(_look);
    out.fov = config.render.fov;
  }

  private freePose(dt: number, out: Pose): void {
    const fr = this.free;
    _fwd.set(-Math.sin(fr.yaw) * Math.cos(fr.pitch), Math.sin(fr.pitch), -Math.cos(fr.yaw) * Math.cos(fr.pitch));
    _right.set(Math.cos(fr.yaw), 0, -Math.sin(fr.yaw));
    const m = this.freeControls ? this.input.moveAxis() : { x: 0, y: 0 };
    _v.set(0, 0, 0).addScaledVector(_fwd, m.y).addScaledVector(_right, m.x);
    if (this.freeControls && this.input.down('ascend')) _v.y += 1;
    if (this.freeControls && this.input.down('descend')) _v.y -= 1;
    if (_v.lengthSq() > 0) {
      const fast = this.input.down('sprint') ? config.freeCam.fastMultiplier : 1;
      fr.pos.addScaledVector(_v.normalize(), config.freeCam.speed * fast * dt);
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
