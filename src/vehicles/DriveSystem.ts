/**
 * Driving the fire engine. E at the driver's door gets in (stowing the hose
 * and anything else coupled first); the camera goes to third person behind
 * the truck. W/S drive and brake (and back up), A/D steer, E gets out once it
 * is (nearly) stopped, beside the door, setting the parking brake (parked, it
 * does not move).
 *
 * The truck moves by src/vehicles/driving.ts each fixed step. Before a move
 * it tests its box at the new pose against what the player would bump into
 * (trees, rocks, buildings, the lake's deep water) and the play area's edge;
 * if blocked it stops (or bounces back a little at speed). While driving, the
 * player's capsule rides along without colliding, so streaming, the fire and
 * the minimap all follow the truck.
 */
import { Quaternion, Vector3 } from 'three';
import { config } from '../config';
import type { CameraRig, FollowTarget } from '../player/CameraRig';
import type { Input } from '../core/Input';
import type { ContextToken } from '../core/InputContexts';
import type { Interactable } from '../core/interactions';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { PlayerController } from '../player/PlayerController';
import type { World } from '../world/World';
import { clampToPolygon } from '../world/playArea';
import type { HoseHintState } from '../ui/HoseHint';
import { stepDrive, type DriveState, type DriveTuning } from './driving';
import type { PartArea } from './PartHighlight';
import type { Vehicles } from './Vehicles';

/** The driver's door, as an interactable id. */
export const DRIVE_TARGET = 'engine:drive';

const _pos = new Vector3();
const _quat = new Quaternion();
const _c = new Vector3();

export class DriveSystem {
  /** The drive while the player is at the wheel (null: on foot). */
  drive: DriveState | null = null;
  private token: ContextToken | null = null;
  /** What stopped the last move (for the debug overlay), or null. */
  lastBlock: string | null = null;

  constructor(
    private vehicles: Vehicles,
    private physics: PhysicsWorld,
    private world: World,
    private player: PlayerController,
    private input: Input,
    private rig: CameraRig,
    /** Stow the hose and uncouple the suction (the hose system's state). */
    private stowAll: () => void,
    /** True when anything is out: the hose, the water on, the suction. */
    private anythingOut: () => boolean,
  ) {}

  get driving(): boolean {
    return this.drive !== null;
  }

  private get engine() {
    return this.vehicles.engine;
  }

  private tuning(): DriveTuning {
    const d = config.vehicles.driving;
    return { ...d, wheelbase: this.engine.layout.wheelbase, maxGrade: Math.sin(d.maxSlope) };
  }

  // ------------------------------------------------------------ on foot

  /** The driver's door, in the cab's side (engine model space). */
  areaOf(id: string | null): PartArea | null {
    if (id !== DRIVE_TARGET || !this.engine.present || this.driving) return null;
    const c = config.vehicles.fireEngine;
    const [, , dz] = this.engine.layout.driverDoor;
    const y0 = c.frameTop + 0.1, y1 = c.cab.roof - 0.12;
    return { center: [c.cabWidth / 2, (y0 + y1) / 2, dz], size: [0.08, y1 - y0, 1.1] };
  }

  interactables(): Interactable[] {
    // Not while it may not be driven (a scene has it, say).
    if (!this.engine.present || this.driving || !this.engine.state.can('drive')) return [];
    const a = this.areaOf(DRIVE_TARGET)!;
    const v = _c.set(...a.center).applyMatrix4(this.engine.group.matrixWorld);
    return [{ id: DRIVE_TARGET, center: [v.x, v.y, v.z], shape: 'sphere', size: [config.vehicles.driving.reach], goto: null, use: null, prompt: this.anythingOut() ? 'Stow everything and drive' : 'Drive' }];
  }

  /** E at the driver's door: stow what is out, get in, camera behind. */
  enter(): void {
    const e = this.engine;
    if (!e.present || this.driving) return;
    this.stowAll();
    e.state.uncoupleAll();
    if (!e.state.enter('player').ok) return;
    this.drive = { x: e.pose.x, z: e.pose.z, yaw: e.pose.yaw, speed: 0, steer: 0 };
    this.player.setRiding(true);
    this.token = this.input.contexts.push('driving');
    this.input.flush();
    this.rig.followVehicle(this.follow, (x, z) => this.world.surfaceHeight(x, z));
  }

  /** What the camera follows: the truck as drawn this frame. */
  private follow = (): FollowTarget | null => {
    const e = this.engine;
    if (!e.present) return null;
    const p = e.group.position;
    return { x: p.x, y: p.y, z: p.z, yaw: e.pose.yaw, speed: this.drive?.speed ?? 0 };
  };

  // ------------------------------------------------------------ at the wheel

  /** Slow enough to get out. */
  get canExit(): boolean {
    return !!this.drive && Math.abs(this.drive.speed) <= config.vehicles.driving.exitSpeed;
  }

  /** E while driving: get out beside the driver's door (only when nearly stopped). */
  exit(force = false): void {
    if (!this.drive || (!force && !this.canExit)) return;
    const e = this.engine;
    e.state.exit();
    if (this.token) this.input.contexts.pop(this.token);
    this.token = null;
    this.drive = null;
    e.setSteer(0);
    e.settle();
    this.player.setRiding(false);
    let x = this.player.curr.x, z = this.player.curr.z;
    // Beside the driver's door, facing the way the truck points (the player's yaw 0 faces -Z, the truck's +Z).
    let yaw = this.rig.viewYaw;
    if (e.present) {
      const [dx, , dz] = e.layout.driverDoor;
      const out = config.vehicles.driving.exitOut;
      const v = _c.set(dx + out, 0, dz).applyMatrix4(e.group.matrixWorld);
      x = v.x;
      z = v.z;
      yaw = e.pose.yaw + Math.PI;
    }
    this.player.teleport(x, this.world.surfaceHeight(x, z), z, yaw);
    this.player.pitch = 0;
    this.rig.setMode('player');
    this.input.flush();
  }

  /** One fixed step at the wheel. */
  fixedUpdate(dt: number): void {
    const d = this.drive;
    if (!d) return;
    const e = this.engine;
    // Taken away (debug panel) or the driver put out: back on foot.
    if (!e.present || e.state.driver === null) {
      this.exit(true);
      return;
    }
    const active = this.input.contexts.top === 'driving';
    const m = active ? this.input.moveAxis() : { x: 0, y: 0 };
    // The slope along the heading: the nose's rise (the truck sits on the ground under its wheels).
    const grade = _c.set(0, 0, 1).applyQuaternion(e.group.quaternion).y;
    const next = stepDrive(d, { throttle: m.y, steer: -m.x, grade }, this.tuning(), dt);
    // Blocked where it would go, unless it is already stuck where it is (parked against something): then let it drive out.
    this.lastBlock = this.blockedBy(next.x, next.z, next.yaw);
    if (this.lastBlock && !this.blockedBy(d.x, d.z, d.yaw)) {
      const b = config.vehicles.driving.bounce;
      d.speed = Math.abs(d.speed) < 1 ? 0 : -d.speed * b;
      d.steer = next.steer;
    } else {
      Object.assign(d, next);
    }
    e.setPose(d.x, d.z, d.yaw);
    e.setSteer(d.steer);
    // The player rides along (inside the cab), so streaming and the rest follow the truck.
    this.player.teleport(d.x, this.world.surfaceHeight(d.x, d.z), d.z);
  }

  /** Would the truck at this pose hit something, or leave the play area? What stops it, or null. */
  blockedBy(x: number, z: number, yaw: number): string | null {
    const e = this.engine;
    const L = e.layout;
    const c = config.vehicles.fireEngine;
    const half = Math.max(c.bodyWidth, c.cabWidth) / 2;
    // The play area's edge: every corner inside it.
    const s = Math.sin(yaw), co = Math.cos(yaw);
    for (const [lx, lz] of [[half, L.front], [-half, L.front], [half, L.rear], [-half, L.rear]]) {
      const wx = x + lx * co + lz * s, wz = z - lx * s + lz * co;
      const [cx, cz] = clampToPolygon(this.world.fields.bounds, wx, wz, config.physics.boundsInset);
      if (Math.abs(cx - wx) > 1e-6 || Math.abs(cz - wz) > 1e-6) return 'edge';
    }
    // Too steep: it will not drive onto ground steeper than maxSlope (it may still drive off steep ground).
    e.poseAt(x, z, yaw, _pos, _quat);
    const tilt = Math.acos(Math.min(1, _c.set(0, 1, 0).applyQuaternion(_quat).y));
    if (tilt > config.vehicles.driving.maxSlope) {
      e.poseAt(e.pose.x, e.pose.z, e.pose.yaw, _pos, _quat);
      const now = Math.acos(Math.min(1, _c.set(0, 1, 0).applyQuaternion(_quat).y));
      if (tilt > now) return 'slope';
      e.poseAt(x, z, yaw, _pos, _quat);
    }
    // Obstacles: the truck's box, lifted clear of kerbs and roots.
    const lift = config.vehicles.driving.clearance;
    const h = c.cab.roof - lift;
    _c.set(0, lift + h / 2, (L.front + L.rear) / 2).applyQuaternion(_quat).add(_pos);
    const q = { x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w };
    return this.physics.overlapsBox(_c, { x: half, y: h / 2, z: (L.front - L.rear) / 2 }, q, e.body);
  }

  /** The driving controls (the hint at the bottom centre). */
  hint(): HoseHintState | null {
    if (!this.drive || !config.hose.hint) return null;
    const controls: HoseHintState['controls'] = [
      [['W', 'S'], 'Drive / reverse'],
      [['A', 'D'], 'Steer'],
    ];
    if (this.canExit) controls.push([['E'], 'Exit']);
    return { controls, tank: null, warning: null };
  }
}
