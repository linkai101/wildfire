/**
 * Editor-side meshes for every editable entity, kept in step with the
 * LevelDoc. Hand-placed props are drawn here, not by the World (it is built
 * with drawHandPlaced: false), so a gizmo drag moves them instantly:
 *  - kit props: the kit model, with the same kit materials as the game
 *  - procedural props: the registry builder, with the shared stylised material
 *  - markers: a coloured head with a facing arrow on a post to the ground
 *  - triggers: translucent box or sphere
 *  - dressing areas: a low translucent column at the area's radius
 *
 * Each view's root carries its transform in level terms. `applyTransform`
 * writes entity -> root, `readTransform` root -> entity, and y is always an
 * offset above the ground, as in level.json.
 */
import { type BufferGeometry, BoxGeometry, ConeGeometry, CylinderGeometry, FrontSide, Group, Mesh, MeshBasicMaterial, type Object3D, type Raycaster, SphereGeometry } from 'three';
import { config } from '../config';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import { townAtlas } from '../world/town/TownModels';
import type { World } from '../world/World';
import { propTypes } from '../world/PropRegistry';
import { buildFireEngine, buildFireEngineWheel } from '../world/props/fireEngine';
import { fireEngineLayout } from '../vehicles/fireEngineLayout';
import type { KitLibrary } from '../world/kit/KitLibrary';
import { KitStyles, prepareKitModel } from '../world/kit/KitStyles';
import { kitModels, kitPropModel, styleKey } from '../world/kit/manifest';
import type { DressingArea, LevelMarker, LevelProp, LevelTrigger } from '../world/levelTypes';
import { roundCoord } from '../world/levelFormat';
import { refKey, type Entity, type EntityKind, type EntityRef, type LevelDoc } from './LevelDoc';

interface View {
  ref: EntityRef;
  root: Group;
  /** Entity JSON the view was built from (rebuild when it changes shape). */
  shapeKey: string;
}

const UNIT_BOX = new BoxGeometry(1, 1, 1);
const UNIT_SPHERE = new SphereGeometry(1, 24, 16);
const UNIT_COLUMN = new CylinderGeometry(1, 1, 1, 48, 1, true);
const POST = new CylinderGeometry(0.04, 0.04, 1, 6);
const ARROW = new ConeGeometry(0.18, 0.5, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.55);

let vehicleGeo: { body: BufferGeometry; wheel: BufferGeometry } | null = null;

export class EntityViews {
  readonly group = new Group();
  private views = new Map<string, View>();
  private styles: KitStyles;
  private propMat: StylisedMaterialHandle;
  /** Textured town models (signs, fixtures): the town atlas, made on first use. */
  private texturedMat: StylisedMaterialHandle | null = null;
  private mats = new Map<string, MeshBasicMaterial>();
  private areasVisible = true;

  constructor(
    private kit: KitLibrary,
    private world: () => World,
  ) {
    this.group.name = 'editor-views';
    this.styles = new KitStyles(kit);
    this.propMat = createStylisedMaterial({});
  }

  /** Create, rebuild or drop views to match the document. */
  sync(doc: LevelDoc): void {
    const live = new Set<string>();
    for (const ref of doc.refs()) {
      const key = refKey(ref);
      live.add(key);
      const e = doc.get(ref)!;
      const shapeKey = shapeOf(ref.kind, e);
      let v = this.views.get(key);
      if (v && v.shapeKey !== shapeKey) {
        this.drop(v);
        v = undefined;
      }
      if (!v) {
        v = { ref, root: this.build(ref.kind, e), shapeKey };
        v.root.userData.ref = ref;
        this.views.set(key, v);
        this.group.add(v.root);
      }
      this.applyTransform(v.root, ref.kind, e);
    }
    for (const [key, v] of this.views) if (!live.has(key)) this.drop(v);
  }

  root(ref: EntityRef | null): Group | undefined {
    return ref ? this.views.get(refKey(ref))?.root : undefined;
  }

  /** The entity under the ray. Areas lose to anything else they overlap. */
  pick(ray: Raycaster): EntityRef | null {
    const hits = ray.intersectObjects(this.group.children, true);
    let area: EntityRef | null = null;
    for (const h of hits) {
      let o: Object3D | null = h.object;
      while (o && !o.userData.ref) o = o.parent;
      if (!o || !o.visible) continue;
      const ref = o.userData.ref as EntityRef;
      if (ref.kind !== 'area') return ref;
      area ??= ref;
    }
    return area;
  }

  setAreasVisible(on: boolean): void {
    this.areasVisible = on;
    for (const v of this.views.values()) if (v.ref.kind === 'area') v.root.visible = on;
  }

  /** A standalone view (also used for the placement ghost). */
  build(kind: EntityKind, e: Entity): Group {
    const root = new Group();
    if (kind === 'prop') this.buildProp(root, e as LevelProp);
    else if (kind === 'marker') this.buildMarker(root, e as LevelMarker);
    else if (kind === 'trigger') {
      const t = e as LevelTrigger;
      const c = config.editor;
      root.add(new Mesh(t.shape === 'sphere' ? UNIT_SPHERE : UNIT_BOX, this.basic(c.triggerColor, c.triggerOpacity)));
    } else {
      const c = config.editor;
      const col = new Mesh(UNIT_COLUMN, this.basic(c.areaColor, c.areaOpacity));
      col.position.y = c.areaHeight / 2 - 1;
      col.scale.y = c.areaHeight;
      root.add(col);
      root.visible = this.areasVisible;
    }
    root.name = `${kind}:${e.id}`;
    return root;
  }

  /** Entity -> view root. */
  applyTransform(root: Object3D, kind: EntityKind, e: Entity): void {
    const h = this.world().sampler;
    if (kind === 'area') {
      const a = e as DressingArea;
      root.position.set(a.center[0], h.height(a.center[0], a.center[1]), a.center[1]);
      root.rotation.set(0, 0, 0);
      root.scale.set(a.radius, 1, a.radius);
      return;
    }
    const p = (e as LevelProp | LevelMarker | LevelTrigger).position;
    root.position.set(p[0], h.height(p[0], p[2]) + p[1], p[2]);
    root.rotation.set(0, 'rotationY' in e ? (e.rotationY ?? 0) : 0, 0);
    if (kind === 'prop') root.scale.setScalar((e as LevelProp).scale);
    else if (kind === 'trigger') {
      const t = e as LevelTrigger;
      if (t.shape === 'sphere') root.scale.setScalar(t.size[0]);
      else root.scale.set(t.size[0], t.size[1], t.size[2]);
    } else root.scale.setScalar(1);
    if (kind === 'marker') this.fitPost(root, p[1]);
  }

  /** View root -> entity (mutates `e`). Lengths and angles are rounded for tidy JSON. */
  readTransform(root: Object3D, kind: EntityKind, e: Entity): void {
    const h = this.world().sampler;
    const { x, y, z } = root.position;
    const rx = roundCoord(x);
    const rz = roundCoord(z);
    if (kind === 'area') {
      const a = e as DressingArea;
      a.center = [rx, rz];
      a.radius = roundCoord(Math.max(0.5, root.scale.x));
      return;
    }
    const o = e as LevelProp | LevelMarker | LevelTrigger;
    o.position = [rx, roundCoord(y - h.height(x, z)), rz];
    if (kind === 'prop' || kind === 'marker') (o as LevelProp).rotationY = roundCoord(root.rotation.y);
    if (kind === 'prop') (o as LevelProp).scale = roundCoord(Math.max(0.01, root.scale.x));
    if (kind === 'trigger') {
      const t = o as LevelTrigger;
      const s = root.scale;
      t.size = t.shape === 'sphere' ? [roundCoord(Math.max(0.1, s.x))] : [s.x, s.y, s.z].map((v) => roundCoord(Math.max(0.1, v)));
    }
  }

  /** Stretch a marker's post from its head down to the ground. */
  fitPost(root: Object3D, height: number): void {
    const post = root.getObjectByName('post');
    if (!post) return;
    post.visible = height > 0.05;
    post.scale.y = Math.max(0.01, height);
    post.position.y = -height / 2;
  }

  dispose(): void {
    for (const v of this.views.values()) this.drop(v);
    this.styles.dispose();
    this.propMat.material.dispose();
    this.propMat.depth.dispose();
    this.texturedMat?.material.dispose();
    this.texturedMat?.depth.dispose();
    this.mats.forEach((m) => m.dispose());
  }

  private drop(v: View): void {
    this.group.remove(v.root);
    disposeOwned(v.root);
    this.views.delete(refKey(v.ref));
  }

  private buildProp(root: Group, p: LevelProp): void {
    if (p.type === 'kit') {
      const name = kitPropModel(p);
      const model = name ? this.kit.models.get(name) : undefined;
      if (!model) return void root.add(this.placeholder());
      const cat = kitModels[model.name].category;
      prepareKitModel(model, cat);
      const band = () => ({ near: null, far: config.editor.kitViewFar, fade: config.kit.fade });
      for (const part of model.parts) {
        const handle = this.styles.get(styleKey(model.name, part.material), part.material, cat, 'editor', band);
        const mesh = new Mesh(part.geometry, handle.material);
        mesh.customDepthMaterial = handle.depth;
        mesh.castShadow = cat === 'tree' || cat === 'bush' || cat === 'rock';
        mesh.receiveShadow = true;
        root.add(mesh);
      }
      return;
    }
    const def = propTypes[p.type];
    if (!def) return void root.add(this.placeholder());
    const geo = def.build(this.world().fields.pal, p.params ?? {});
    const mat = geo.getAttribute('uv') && townAtlas() ? (this.texturedMat ??= createStylisedMaterial({ map: townAtlas()!, alphaTest: config.town.atlasAlphaTest })) : this.propMat;
    const mesh = new Mesh(geo, mat.material);
    mesh.customDepthMaterial = mat.depth;
    mesh.castShadow = def.castShadow;
    mesh.receiveShadow = true;
    mesh.userData.ownsGeometry = true;
    root.add(mesh);
  }

  private buildMarker(root: Group, m: LevelMarker): void {
    const c = config.minimap.markerColors[m.kind] ?? config.minimap.propColor;
    const mat = this.basic(c, 1);
    const head = new Mesh(UNIT_SPHERE, mat);
    head.scale.setScalar(config.editor.markerHead);
    const arrow = new Mesh(ARROW, mat);
    const post = new Mesh(POST, mat);
    post.name = 'post';
    root.add(head, arrow, post);
    if (m.kind === 'vehicleSpot') root.add(this.vehicleGhost());
  }

  /** A vehicle spot shows the fire engine parked on it (markers face -Z, the model +Z). Geometry shared, not owned. */
  private vehicleGhost(): Group {
    vehicleGeo ??= { body: buildFireEngine(), wheel: buildFireEngineWheel() };
    const g = new Group();
    g.rotation.y = Math.PI;
    g.add(new Mesh(vehicleGeo.body, this.propMat.material));
    for (const w of fireEngineLayout(config.vehicles.fireEngine).wheels) {
      const mesh = new Mesh(vehicleGeo.wheel, this.propMat.material);
      mesh.position.set(...w.pos);
      mesh.scale.x = w.widthScale;
      g.add(mesh);
    }
    return g;
  }

  /** Unknown prop type or missing model: a small box so it can still be selected. */
  private placeholder(): Mesh {
    const m = new Mesh(UNIT_BOX, this.basic('#FF00FF', 0.6));
    m.position.y = 0.5;
    return m;
  }

  /** Flat helper materials, shared by colour and opacity. */
  private basic(color: string, opacity: number): MeshBasicMaterial {
    const key = `${color}|${opacity}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, side: FrontSide, fog: false });
      this.mats.set(key, m);
    }
    return m;
  }
}

/** What forces a view rebuild (not just a transform): the model, type, shape or kind. */
function shapeOf(kind: EntityKind, e: Entity): string {
  if (kind === 'prop') {
    const p = e as LevelProp;
    return JSON.stringify([p.type, p.type === 'kit' ? kitPropModel(p) : p.params ?? null]);
  }
  if (kind === 'marker') return (e as LevelMarker).kind;
  if (kind === 'trigger') return (e as LevelTrigger).shape;
  return '';
}

/** Dispose geometry built for this view only (shared kit and helper geometry stays). */
function disposeOwned(root: Object3D): void {
  root.traverse((o) => {
    if (o instanceof Mesh && o.userData.ownsGeometry) o.geometry.dispose();
  });
}
