/**
 * The fire finder in the lookout's cab: an instrument the player stands at
 * (the trigger tagged `use:firefinder`). Using it, the view goes to the
 * rear sight's peep and looks out through the front sight's hair; the mouse
 * (and left and right) turn the sights round the map table, and the bearing
 * they are on shows as it would be read off the ring. E takes a reading
 * (`finder:reading` on the event bus, which a scene can wait for); S steps
 * back. The sights and the dial (laid to the world's north) are drawn here,
 * on the cab's map table, so they turn and line up whichever way the tower
 * faces. Tuning: config.fireFinder. The maths is in fireFinder.ts.
 */
import { Euler, Mesh, Vector3, type Scene } from 'three';
import { config } from '../config';
import type { EventBus, GameEvents } from '../core/EventBus';
import type { Input } from '../core/Input';
import type { ContextToken } from '../core/InputContexts';
import type { CameraRig } from '../player/CameraRig';
import type { PlayerController } from '../player/PlayerController';
import { FinderReadout } from '../ui/FinderReadout';
import type { HoseHintState } from '../ui/HoseHint';
import type { Level } from '../world/levelTypes';
import { footingsOf, propTypes } from '../world/PropRegistry';
import { buildFireFinderDial, buildFireFinderSights } from '../world/props/buildings';
import { cabFurniture } from '../world/props/lookoutLayout';
import type { World } from '../world/World';
import { bearingToYaw, compassPoint, formatBearing, turnDegrees, wrapDeg, yawToBearing } from './bearings';

const DEG = Math.PI / 180;
const _e = new Euler(0, 0, 0, 'YXZ');

export class FireFinder {
  /** The trigger it was used from while the player is at it, else null. */
  using: string | null = null;
  /** The bearing the sights are on (degrees from north). */
  bearing = 0;
  /** Where the map table's centre is (world x, z); null with no lookout in the world. */
  readonly at: { x: number; z: number } | null = null;
  private pitch = 0;
  private sights: Mesh | null = null;
  private base = new Vector3();
  private peep = { y: 0, r: 0 };
  private token: ContextToken | null = null;
  private readout = new FinderReadout();
  /** The reading just taken, and how long it still shows (s). */
  private taken: { text: string; t: number } | null = null;

  constructor(
    scene: Scene,
    world: World,
    level: Level,
    private input: Input,
    private rig: CameraRig,
    private player: PlayerController,
    private events: EventBus<GameEvents>,
  ) {
    const cab = level.props.find((p) => p.type === 'lookoutInterior');
    const spot = cabFurniture(config.buildings.lookout).find((f) => f.kind === 'firefinder');
    if (!cab || !spot) return;
    const [px, py, pz] = cab.position;
    const rot = cab.rotationY;
    // The finder in tower space, turned and moved with the cab.
    const lx = (spot.box.min[0] + spot.box.max[0]) / 2, lz = (spot.box.min[2] + spot.box.max[2]) / 2;
    const x = px + (lx * Math.cos(rot) + lz * Math.sin(rot)) * cab.scale;
    const z = pz + (-lx * Math.sin(rot) + lz * Math.cos(rot)) * cab.scale;
    // Grounded as World grounds the cab: on the lowest footing.
    const def = propTypes.lookoutInterior;
    const s = world.sampler;
    const feet = Math.min(...footingsOf(def, cab.params ?? {}, [px, pz], rot, cab.scale).map(([fx, fz]) => s.height(fx, fz)));
    this.base.set(x, Math.min(s.height(px, pz), feet) + py, z);
    this.at = { x, z };
    const mat = world.propMaterial;
    const sights = buildFireFinderSights();
    this.peep = sights.peep;
    this.sights = new Mesh(sights.geometry, mat.material);
    this.sights.customDepthMaterial = mat.depth;
    this.sights.castShadow = this.sights.receiveShadow = true;
    this.sights.name = 'firefinder_sights';
    this.sights.position.copy(this.base);
    const dial = new Mesh(buildFireFinderDial(), mat.material);
    dial.receiveShadow = true;
    dial.name = 'firefinder_dial';
    dial.position.copy(this.base);
    scene.add(this.sights, dial);
    // At rest the sights point the way the tower faces.
    this.turnTo(yawToBearing(rot + Math.PI));
  }

  get open(): boolean {
    return this.using !== null;
  }

  /** Step up to the finder (from trigger `trigger`): the sights swing to where the player looks, and the view goes to the peep. */
  enter(trigger: string): void {
    if (this.open || !this.sights) return;
    this.using = trigger;
    this.turnTo(yawToBearing(this.player.yaw));
    this.pitch = 0;
    this.token = this.input.contexts.push('instrument');
    this.pose();
    this.rig.setMode('cinematic', config.fireFinder.blend);
  }

  /** Step back: the player looks the way the sights do. */
  exit(): void {
    if (!this.open) return;
    this.using = null;
    this.taken = null;
    if (this.token) this.input.contexts.pop(this.token);
    this.token = null;
    this.player.yaw = bearingToYaw(this.bearing);
    this.player.pitch = this.pitch;
    this.rig.setMode('player', config.fireFinder.blend);
    this.readout.show(null, null);
  }

  /** Each frame, before the camera: turn the sights, take a reading or step back. */
  frame(dt: number, paused: boolean): void {
    if (!this.open) return;
    const c = config.fireFinder;
    if (this.taken && !paused) {
      this.taken.t -= dt;
      if (this.taken.t <= 0) this.taken = null;
    }
    this.readout.show(paused ? null : { degrees: formatBearing(this.bearing), point: compassPoint(this.bearing) }, this.taken?.text ?? null);
    if (paused) return;
    const i = this.input;
    const look = i.consumeLook();
    const keys = (i.down('moveRight') ? 1 : 0) - (i.down('moveLeft') ? 1 : 0);
    this.turnTo(this.bearing + turnDegrees(look.yaw * c.turn) + keys * c.keyTurn * dt);
    this.pitch = Math.max(-c.pitchDown * DEG, Math.min(c.pitchUp * DEG, this.pitch + look.pitch * c.turn));
    this.pose();
    if (i.pressed('interact')) {
      const reading = Math.round(this.bearing) % 360;
      this.taken = { text: `${formatBearing(reading)}° ${compassPoint(reading)}`, t: c.readingShow };
      this.events.emit('finder:reading', { bearing: reading, x: this.at!.x, z: this.at!.z });
    }
    if (i.pressed('moveBack')) this.exit();
  }

  /** The controls shown while at it. */
  controls(): HoseHintState {
    return { controls: [[['mouse'], 'Turn the sights'], [['E'], 'Take a reading'], [['S'], 'Step back']], tank: null, warning: null };
  }

  private turnTo(deg: number): void {
    this.bearing = wrapDeg(deg);
    if (this.sights) this.sights.rotation.y = bearingToYaw(this.bearing);
  }

  /** The eye at the rear sight's peep, looking along the sights. */
  private pose(): void {
    const c = config.fireFinder;
    const yaw = bearingToYaw(this.bearing);
    const back = this.peep.r + c.back;
    // The rear sight is opposite the front one: behind the centre, the way the sights look from.
    const cin = this.rig.cinematic;
    cin.pos.set(this.base.x + Math.sin(yaw) * back, this.base.y + this.peep.y + c.rise, this.base.z + Math.cos(yaw) * back);
    cin.quat.setFromEuler(_e.set(this.pitch, yaw, 0, 'YXZ'));
    cin.fov = c.fov;
  }
}
