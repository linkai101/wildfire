/**
 * The fire engine's layout from config.vehicles.fireEngine: the numbers the
 * mesh, the colliders and gameplay share (wheels, ports, the driver's door
 * and seat, collision boxes). Pure: no Three.js.
 *
 * Model space: metres, origin on the ground under the middle of the vehicle,
 * +Z forward, +X the driver's (left) side, -X the right (kerb) side.
 */
import type { LocalBox, PortDef, Vec3 } from './vehicleTypes';

export interface FireEngineConfig {
  length: number;
  bodyWidth: number;
  cabWidth: number;
  frontAxle: number;
  rearAxle: number;
  wheelRadius: number;
  tyreWidth: number;
  track: number;
  rearTyreScale: number;
  frameTop: number;
  hood: { front: number; back: number; nose: number; width: number };
  cab: { roof: number; back: number; windshieldFoot: number; windshieldTop: number };
  body: { top: number; doorBottom: number; doorTop: number; compartments: number };
}

export interface WheelDef {
  id: 'frontLeft' | 'frontRight' | 'rearLeft' | 'rearRight';
  /** Hub centre (model space). */
  pos: Vec3;
  steer: boolean;
  /** Width scale of the tyre (paired rears are wider). */
  widthScale: number;
}

export interface FireEngineLayout {
  /** Front and back ends (z) and half widths. */
  front: number;
  rear: number;
  wheels: WheelDef[];
  wheelbase: number;
  ports: PortDef[];
  /** Where the player stands to get in (ground level, outside the driver's door), and where they sit (eye). */
  driverDoor: Vec3;
  driverEye: Vec3;
  /** Simplified collision (never the mesh). */
  collision: LocalBox[];
}

export function fireEngineLayout(c: FireEngineConfig): FireEngineLayout {
  const half = c.length / 2;
  const front = half;
  const rear = -half;
  const r = c.wheelRadius;
  const tx = c.track / 2;
  const wheels: WheelDef[] = [
    { id: 'frontLeft', pos: [tx, r, c.frontAxle], steer: true, widthScale: 1 },
    { id: 'frontRight', pos: [-tx, r, c.frontAxle], steer: true, widthScale: 1 },
    { id: 'rearLeft', pos: [tx, r, c.rearAxle], steer: false, widthScale: c.rearTyreScale },
    { id: 'rearRight', pos: [-tx, r, c.rearAxle], steer: false, widthScale: c.rearTyreScale },
  ];
  const bw = c.bodyWidth / 2;
  // Pump panel on the back wall: two discharges, the large intake (drafting or a hydrant) low in the middle;
  // a side intake (hydrant supply) on the right, behind the rear wheel; the booster reel on top behind the cab.
  const panelY = c.frameTop + 0.3;
  const ports: PortDef[] = [
    { id: 'discharge-left', kind: 'discharge', pos: [0.68, panelY, rear - 0.12], dir: [0, 0, -1] },
    { id: 'discharge-right', kind: 'discharge', pos: [-0.68, panelY, rear - 0.12], dir: [0, 0, -1] },
    { id: 'intake-rear', kind: 'intake', suction: true, pos: [0, c.frameTop + 0.1, rear - 0.14], dir: [0, 0, -1] },
    { id: 'intake-side', kind: 'intake', pos: [-bw - 0.1, c.frameTop + 0.15, rear + 1.0], dir: [-1, 0, 0] },
    { id: 'reel', kind: 'reel', pos: [0, c.body.top + 0.4, c.cab.back - 0.75], dir: [0, 0, -1] },
  ];
  const cw = c.cabWidth / 2;
  const doorZ = (c.cab.windshieldTop + c.cab.back) / 2 + 0.55;
  const low = 0.25;
  return {
    front,
    rear,
    wheels,
    wheelbase: c.frontAxle - c.rearAxle,
    ports,
    driverDoor: [cw + 0.7, 0, doorZ],
    driverEye: [cw - 0.6, c.cab.roof - 0.55, doorZ - 0.3],
    collision: [
      // The hood, the cab, the compartment body and tailboard.
      { min: [-cw, low, c.cab.windshieldFoot], max: [cw, c.hood.back, front] },
      { min: [-cw, low, c.cab.back], max: [cw, c.cab.roof, c.cab.windshieldFoot] },
      { min: [-bw, low, rear - 0.2], max: [bw, c.body.top, c.cab.back] },
    ],
  };
}
