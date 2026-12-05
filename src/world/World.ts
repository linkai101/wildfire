/**
 * Builds the environment from level data: terrain, lake, ridgelines,
 * vegetation, grass, props and kit dressing. `rebuild()` tears it down and builds again
 * (palette or terrain edits in the tuning panel).
 */
import { Group, Mesh, type Scene, type Vector3, type WebGLRenderer } from 'three';
import { config } from '../config';
import { biomes, type BiomeName } from '../art/palette';
import { createStylisedMaterial, type StylisedMaterialHandle } from '../art/StylisedMaterial';
import { HeightSampler } from './HeightSampler';
import { WorldFields } from './fields';
import type { Level } from './levelTypes';
import { Terrain } from './Terrain';
import { Water } from './Water';
import { Ridgelines } from './Ridgelines';
import { Vegetation, type Clearance } from './Vegetation';
import { Grass } from './Grass';
import { GroundCover } from './GroundCover';
import { clearRadiusOf, propTypes, treePropTypes } from './PropRegistry';
import type { ScatterInstance } from './scatter';
import { transformShape, type PropCollision } from '../physics/shapes';
import { resampleSpline } from './HeightSampler';
import { dressArea, dressPath, type DressingEnv, type DressingItem } from './dressing';
import { KIT_CLEARANCE_FRACTION, KitDressing, kitFootprint, type PlacedKitItem } from './kit/KitDressing';
import { KitStyles } from './kit/KitStyles';
import type { KitLibrary } from './kit/KitLibrary';
import { kitPropModel } from './kit/manifest';
import type { ShadowRect } from './vegLod';

export interface WorldOptions {
  /**
   * Draw hand-placed props (level.props). The editor turns this off and draws
   * them itself so they move instantly; their scatter clearances still apply.
   */
  drawHandPlaced?: boolean;
}

export class World {
  sampler!: HeightSampler;
  fields!: WorldFields;
  terrain!: Terrain;
  water!: Water;
  ridges!: Ridgelines;
  vegetation!: Vegetation;
  grass!: Grass;
  groundCover!: GroundCover;
  dressing!: KitDressing;
  private kitStyles!: KitStyles;
  readonly root = new Group();
  private props = new Group();
  private propMat: StylisedMaterialHandle;
  private terrainMat: StylisedMaterialHandle;
  biomeName: BiomeName;
  /** Static collision for props, already in world space. */
  staticCollision: PropCollision[] = [];

  constructor(
    private scene: Scene,
    public level: Level,
    biomeOverride: string | null | undefined,
    private kit: KitLibrary,
    private renderer: WebGLRenderer,
    private opts: WorldOptions = {},
  ) {
    this.root.name = 'world';
    this.biomeName = (biomeOverride && biomeOverride in biomes ? biomeOverride : level.biome) as BiomeName;
    this.propMat = createStylisedMaterial({});
    this.terrainMat = createStylisedMaterial({});
    this.scene.add(this.root);
    this.build();
  }

  private build(): void {
    const t0 = performance.now();
    const level = this.level;
    const biome = biomes[this.biomeName];
    this.sampler = new HeightSampler(level, config.height);
    this.fields = new WorldFields(this.sampler, level.zones, biome, config.vegetation, level.terrain.size, level.terrain.seed);

    this.terrain = new Terrain(this.fields, level.terrain.size, this.terrainMat.material, this.terrainMat.depth);
    this.root.add(this.terrain.group);

    this.water = new Water(this.fields);
    if (this.water.mesh) this.root.add(this.water.mesh);

    this.ridges = new Ridgelines();
    this.root.add(this.ridges.group);

    // Props: buildings/rocks as meshes, trees routed to the instanced vegetation.
    this.props = new Group();
    this.props.name = 'props';
    this.staticCollision = [];
    const clearances: Clearance[] = [];
    const extraTrees: ScatterInstance[] = [];
    const draw = this.opts.drawHandPlaced ?? true;
    for (const p of level.props) {
      const [x, y, z] = p.position;
      const ground = this.sampler.height(x, z);
      if (!draw) {
        // Editor: keep the clearance, skip the mesh and colliders (kit props are cleared below).
        const def = propTypes[p.type];
        if (def) clearances.push({ x, z, r: clearRadiusOf(def, p.params ?? {}, p.scale) });
        continue;
      }
      if (treePropTypes.has(p.type)) {
        extraTrees.push({ species: p.type, x, y: ground, z, rotY: p.rotationY, scale: p.scale, tint: 1, variant: Number(p.params?.variant ?? 0) });
        continue;
      }
      if (p.type === 'kit') continue; // drawn by KitDressing
      const def = propTypes[p.type];
      if (!def) {
        console.warn(`Unknown prop type "${p.type}" (${p.id})`);
        continue;
      }
      const mesh = new Mesh(def.build(this.fields.pal, p.params ?? {}), this.propMat.material);
      mesh.customDepthMaterial = this.propMat.depth;
      // y in level data is an offset above the ground at (x, z).
      mesh.position.set(x, ground + y, z);
      mesh.rotation.y = p.rotationY;
      mesh.scale.setScalar(p.scale);
      mesh.castShadow = def.castShadow;
      mesh.receiveShadow = true;
      mesh.name = p.id;
      this.props.add(mesh);
      clearances.push({ x, z, r: clearRadiusOf(def, p.params ?? {}, p.scale) });
      if (def.collision) {
        const c = def.collision(mesh.geometry, p.params ?? {});
        const pos: [number, number, number] = [mesh.position.x, mesh.position.y, mesh.position.z];
        this.staticCollision.push({ surface: c.surface, shapes: c.shapes.map((s) => transformShape(s, pos, p.rotationY, p.scale)) });
      }
    }
    this.root.add(this.props);

    this.kitStyles = new KitStyles(this.kit);
    this.dressing = new KitDressing(this.kit, this.kitStyles, this.dressingItems(clearances));
    this.root.add(this.dressing.group);
    for (const c of this.dressing.collision) this.staticCollision.push(c);
    clearances.push(...this.dressing.clearances);
    if (!draw) clearances.push(...this.kitPropClearances());
    for (const a of level.dressing?.areas ?? []) if (a.clearVegetation) clearances.push({ x: a.center[0], z: a.center[1], r: a.radius });

    this.vegetation = new Vegetation(this.fields, level.terrain.size, clearances, [...extraTrees, ...this.dressing.treeInstances], this.kit, this.kitStyles, this.renderer);
    this.root.add(this.vegetation.group);

    this.grass = new Grass(this.fields);
    this.root.add(this.grass.mesh);
    this.groundCover = new GroundCover(this.fields, this.kit, this.kitStyles, this.root);
    console.info(`World built in ${(performance.now() - t0).toFixed(0)} ms (${this.vegetation.instanceCount} near-LOD instances, ${this.dressing.count} kit models)`);
  }

  /** Kit models from level dressing (areas, trail edges) and `kit` props. */
  private dressingItems(propClearances: Clearance[]): PlacedKitItem[] {
    const s = this.sampler;
    const nrm: [number, number, number] = [0, 1, 0];
    const env: DressingEnv = {
      accept: (x, z, rules) => {
        if (!this.fields.isPlayable(x, z)) return false;
        if (s.waterLevel !== null && s.height(x, z) < s.waterLevel + config.kit.waterClearance) return false;
        const hit = s.nearestPath(x, z);
        if (hit && hit.distance < hit.halfWidth + rules.pathMargin) return false;
        s.normal(x, z, 1, nrm);
        if (1 - nrm[1] > rules.maxSlope) return false;
        for (const c of propClearances) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return false;
        return true;
      },
    };
    const tj = config.kit.tintJitter;
    const items: DressingItem[] = [];
    const d = this.level.dressing;
    for (const a of d?.areas ?? []) items.push(...dressArea(a, env, tj));
    for (const pd of d?.paths ?? []) {
      if (pd.path === '@lake') {
        // The shoreline, closed, oriented so positive offsets run away from the water.
        if (!s.lake) continue;
        const loop = s.lake.loop;
        const [ax, az] = loop[0];
        const [bx, bz] = loop[1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        // Left of travel is (-dz, dx); flip the loop if that side is water.
        const left = s.lake.distance(ax - ((bz - az) / len) * 2, az + ((bx - ax) / len) * 2) < 0;
        const pts = left ? [...loop].reverse() : [...loop];
        items.push(...dressPath({ ...pd, sides: pd.sides ?? 'left' }, [...pts, pts[0]], env, tj));
        continue;
      }
      const path = this.level.paths.find((p) => p.id === pd.path);
      if (!path) {
        console.warn(`Dressing ${pd.id}: unknown path "${pd.path}"`);
        continue;
      }
      items.push(...dressPath(pd, resampleSpline(path.points, config.height.pathSampleStep), env, tj));
    }
    // Hand-placed kit props: params.model is a model or set name; y offsets from the ground.
    for (const p of this.opts.drawHandPlaced === false ? [] : this.level.props) {
      if (p.type !== 'kit') continue;
      const model = kitPropModel(p);
      if (!model) {
        console.warn(`Kit prop ${p.id}: unknown model "${String(p.params?.model)}"`);
        continue;
      }
      const [x, y, z] = p.position;
      items.push({ model, x, z, rotY: p.rotationY, scale: p.scale, tint: 1, tiltX: 0, tiltZ: 0, sink: -y });
    }
    return items.map((it) => ({ ...it, y: s.height(it.x, it.z) }));
  }

  /** Scatter clearances of hand-placed kit props (the editor draws them itself). */
  private kitPropClearances(): Clearance[] {
    const out: Clearance[] = [];
    for (const p of this.level.props) {
      const model = p.type === 'kit' ? this.kit.models.get(kitPropModel(p) ?? '') : undefined;
      if (model) out.push({ x: p.position[0], z: p.position[2], r: kitFootprint(model) * p.scale * KIT_CLEARANCE_FRACTION });
    }
    return out;
  }

  rebuild(): void {
    this.disposeContent();
    this.build();
  }

  update(cam: Vector3, forward: Vector3, hfovRad: number, vfovRad: number, sun: ShadowRect): void {
    this.vegetation.update(cam, forward, hfovRad, vfovRad, sun);
    this.dressing.update(cam, forward, hfovRad, vfovRad);
    this.grass.update(cam);
    this.groundCover.update(cam);
    this.ridges.follow(cam.x, cam.z);
  }

  syncConfig(): void {
    this.vegetation.syncConfig();
    this.grass.syncConfig();
    this.groundCover.syncConfig();
    this.water.syncConfig();
    this.kitStyles.sync();
    this.dressing.invalidate();
  }

  private disposeContent(): void {
    this.terrain.dispose();
    this.water.dispose();
    this.ridges.dispose();
    this.vegetation.dispose();
    this.grass.dispose();
    this.groundCover.dispose();
    this.dressing.dispose();
    this.kitStyles.dispose();
    this.props.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
    this.root.clear();
  }
}
