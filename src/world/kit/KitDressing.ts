/**
 * Draws placed kit models: one InstancedMesh per model part, with materials
 * from the shared KitStyles. Static colliders (trunk cylinders, rock hulls)
 * and scatter clearances come out alongside. Tints, texture colour and fade
 * distances follow config.kit live (KitStyles.sync).
 *
 * Trees are not drawn here: they go to Vegetation (`treeInstances`) for its
 * LODs, far cards and shadow stand-ins. Everything else is refilled around
 * the camera like vegetation: only instances inside their fade distance, and
 * (for models that cast no shadow) inside the view cone.
 */
import { Color, Euler, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { inViewCone, viewConeHalf } from '../vegLod';
import type { ScatterInstance } from '../scatter';
import { config } from '../../config';
import type { ColliderShape, PropCollision } from '../../physics/shapes';
import type { DressingItem } from '../dressing';
import { INSTANCE_SINK, type Clearance } from '../Vegetation';
import { kitModels, styleKey, type KitCategory } from './manifest';
import type { KitLibrary, KitModel } from './KitLibrary';
import { prepareKitModel, type KitStyles } from './KitStyles';

/** A dressing item with its ground height resolved. */
export interface PlacedKitItem extends DressingItem {
  y: number;
}

/** One model's instances and meshes, refilled around the camera. */
interface Batch {
  cat: KitCategory;
  meshes: InstancedMesh[];
  matrices: Float32Array;
  colors: Float32Array;
  /** x, z per instance. */
  pos: Float32Array;
  /** Shadow casters keep instances behind the camera (their shadows may be in view). */
  coneCull: boolean;
}

/** Hull points are pulled in slightly so the player is not stopped by air. */
const HULL_SHRINK = 0.95;
/** Fraction of a model's footprint radius kept clear of procedural trees. */
export const KIT_CLEARANCE_FRACTION = 0.6;

const _q = new Quaternion();
const _e = new Euler(0, 0, 0, 'YXZ');
const _p = new Vector3();
const _s = new Vector3();
const _v = new Vector3();
const _c = new Color();

export class KitDressing {
  readonly group = new Group();
  readonly collision: PropCollision[] = [];
  readonly clearances: Clearance[] = [];
  /** Placed trees, for Vegetation (species `kit:<model>`). */
  readonly treeInstances: ScatterInstance[] = [];
  private meshes: InstancedMesh[] = [];
  private batches: Batch[] = [];
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastFx = 0;
  private lastFz = 0;
  private lastFy = 0;
  count = 0;

  constructor(
    lib: KitLibrary,
    private styles: KitStyles,
    items: PlacedKitItem[],
  ) {
    this.group.name = 'kit-dressing';
    const byModel = new Map<string, PlacedKitItem[]>();
    for (const it of items) {
      if (!lib.models.has(it.model)) continue;
      let list = byModel.get(it.model);
      if (!list) byModel.set(it.model, (list = []));
      list.push(it);
    }
    byModel.forEach((list, name) => this.addModel(lib.models.get(name)!, list));
  }

  private addModel(model: KitModel, items: PlacedKitItem[]): void {
    const def = kitModels[model.name];
    const cat = def.category;
    prepareKitModel(model, cat);
    const band = () => ({ near: null, far: config.kit.far[cat], fade: config.kit.fade });
    const matrices = items.map((it) => {
      _e.set(it.tiltX, it.rotY, it.tiltZ);
      _q.setFromEuler(_e);
      return new Matrix4().compose(_p.set(it.x, it.y - it.sink, it.z), _q, _s.setScalar(it.scale));
    });
    this.count += items.length;
    if (cat === 'tree') {
      // Vegetation lowers instances by its own ground offset; undo it so the sink holds.
      for (const it of items) this.treeInstances.push({ species: `kit:${model.name}`, variant: 0, x: it.x, y: it.y - it.sink + INSTANCE_SINK, z: it.z, rotY: it.rotY, scale: it.scale, tint: it.tint });
    } else {
      const castShadow = cat === 'bush' || cat === 'rock';
      const batch: Batch = {
        cat,
        meshes: [],
        matrices: new Float32Array(items.length * 16),
        colors: new Float32Array(items.length * 3),
        pos: new Float32Array(items.length * 2),
        coneCull: !castShadow,
      };
      items.forEach((it, i) => {
        matrices[i].toArray(batch.matrices, i * 16);
        batch.colors.fill(it.tint, i * 3, i * 3 + 3);
        batch.pos[i * 2] = it.x;
        batch.pos[i * 2 + 1] = it.z;
      });
      for (const part of model.parts) {
        const handle = this.styles.get(styleKey(model.name, part.material), part.material, cat, 'dressing', band);
        const mesh = new InstancedMesh(part.geometry, handle.material, items.length);
        mesh.customDepthMaterial = handle.depth;
        (mesh.instanceMatrix.array as Float32Array).set(batch.matrices);
        mesh.setColorAt(0, _c.setScalar(1));
        (mesh.instanceColor!.array as Float32Array).set(batch.colors);
        // Bounds of all instances: a superset of whatever is refilled later.
        mesh.computeBoundingSphere();
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        mesh.name = `kit:${model.name}:${part.material}`;
        this.meshes.push(mesh);
        batch.meshes.push(mesh);
        this.group.add(mesh);
      }
      this.batches.push(batch);
    }

    const footprint = kitFootprint(model);
    items.forEach((it, i) => {
      this.clearances.push({ x: it.x, z: it.z, r: footprint * it.scale * KIT_CLEARANCE_FRACTION });
      if (def.collide === 'trunk' && model.trunkRadius > 0) {
        const c = Math.cos(it.rotY);
        const s = Math.sin(it.rotY);
        const [tx, tz] = model.trunkCenter;
        const h = config.physics.trunkHeight;
        this.collision.push({
          surface: 'wood',
          shapes: [{ kind: 'cylinder', center: [it.x + (tx * c + tz * s) * it.scale, it.y + h / 2, it.z + (-tx * s + tz * c) * it.scale], radius: model.trunkRadius * it.scale, halfHeight: h / 2 }],
        });
      } else if (def.collide === 'hull') {
        this.collision.push({ surface: 'rock', shapes: [hullOf(model, matrices[i])] });
      }
    });
  }

  /** Refill meshes with the instances inside their fade distance (and the view cone). */
  update(cam: Vector3, forward: Vector3, hfovRad: number, vfovRad: number): void {
    const v = config.vegetation;
    const fl = Math.hypot(forward.x, forward.z) || 1;
    const fx = forward.x / fl;
    const fz = forward.z / fl;
    const moved = Math.hypot(cam.x - this.lastX, cam.z - this.lastZ);
    const turned = fx * this.lastFx + fz * this.lastFz;
    if (moved < v.refreshDistance && turned > Math.cos((v.refreshAngleDeg * Math.PI) / 180) && Math.abs(forward.y - this.lastFy) < Math.sin((v.refreshAngleDeg * Math.PI) / 180)) return;
    this.lastX = cam.x;
    this.lastZ = cam.z;
    this.lastFx = fx;
    this.lastFz = fz;
    this.lastFy = forward.y;
    const k = config.kit;
    const cosHalf = Math.cos(Math.min(Math.PI, viewConeHalf(hfovRad, vfovRad, forward.y) + ((v.refreshAngleDeg + v.coneMarginDeg) * Math.PI) / 180));
    const near2 = k.coneNear ** 2;
    for (const b of this.batches) {
      const far2 = (k.far[b.cat] + k.fade / 2 + v.refreshDistance) ** 2;
      let c = 0;
      const n = b.pos.length / 2;
      const mats = b.meshes.map((m) => m.instanceMatrix.array as Float32Array);
      const cols = b.meshes.map((m) => m.instanceColor!.array as Float32Array);
      for (let i = 0; i < n; i++) {
        const dx = b.pos[i * 2] - cam.x;
        const dz = b.pos[i * 2 + 1] - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > far2) continue;
        if (b.coneCull && d2 > near2 && !inViewCone(dx, dz, fx, fz, cosHalf)) continue;
        for (let m = 0; m < mats.length; m++) {
          mats[m].set(b.matrices.subarray(i * 16, i * 16 + 16), c * 16);
          cols[m].set(b.colors.subarray(i * 3, i * 3 + 3), c * 3);
        }
        c++;
      }
      for (const mesh of b.meshes) {
        mesh.count = c;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, c * 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.clearUpdateRanges();
        mesh.instanceColor!.addUpdateRange(0, c * 3);
        mesh.instanceColor!.needsUpdate = true;
        mesh.visible = c > 0;
      }
    }
  }

  /** Force a refill on the next update (tuning panel changed fade distances). */
  invalidate(): void {
    this.lastX = Infinity;
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.group.clear();
  }
}

/** Largest horizontal distance of any vertex from the model's origin (m, unscaled). */
export function kitFootprint(model: KitModel): number {
  let r = 0;
  for (const p of model.parts) {
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) r = Math.max(r, Math.hypot(pos.getX(i), pos.getZ(i)));
  }
  return r;
}

/** World-space convex hull points of a model under an instance matrix. */
function hullOf(model: KitModel, m: Matrix4): ColliderShape {
  const pts: number[] = [];
  for (const p of model.parts) {
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      _v.set(pos.getX(i) * HULL_SHRINK, pos.getY(i) * HULL_SHRINK, pos.getZ(i) * HULL_SHRINK).applyMatrix4(m);
      pts.push(_v.x, _v.y, _v.z);
    }
  }
  return { kind: 'hull', points: pts };
}
