/**
 * Loads the "Modular Roads" pieces and textures (public/models/roads/, see
 * scripts/import-roads.ts) once at boot: the straight tile's cross-section
 * (roadKit.ts), the dead-end piece as plain triangles, the dirt tile's
 * cross-section, and every texture the roads use (config.roads.textures, the
 * dirt looks', the parking lot's).
 */
import { BufferGeometry, Mesh, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { config } from '../config';
import { extractProfile, extractRibbon, type KitMesh, type KitProfile, type RibbonProfile } from './roadKit';

export interface RoadKit {
  profile: KitProfile;
  end: KitMesh;
  /** The dirt pack's tile, for unpaved roads with a look. */
  dirt: RibbonProfile;
  textures: Map<string, Texture>;
}

/** Every texture name the roads draw with. */
export function roadTextureNames(): string[] {
  const r = config.roads;
  return [...new Set([...Object.values(r.textures), ...Object.values(r.dirt.looks).map((l) => l.texture), r.parking.texture, r.parking.accessible.texture])];
}

let kit: RoadKit | null = null;
let loading: Promise<void> | null = null;

/** Load the road kit (once; later calls share the first). On failure roads are not drawn and a warning is logged. */
export function loadRoadKit(base = `${import.meta.env.BASE_URL}models/roads/`): Promise<void> {
  loading ??= (async () => {
    try {
      const gltf = new GLTFLoader();
      const [tile, end, dirt] = await Promise.all(['Road1', 'Road6_End', config.roads.dirt.tile].map(async (n) => triangles((await gltf.loadAsync(`${base}${n}.glb`)).scene)));
      const loader = new TextureLoader();
      const names = roadTextureNames();
      const textures = new Map<string, Texture>();
      await Promise.all(
        names.map(async (n) => {
          const t = await loader.loadAsync(`${base}${n}.png`);
          t.colorSpace = SRGBColorSpace;
          t.flipY = false; // glTF texture coordinates
          t.anisotropy = config.roads.anisotropy;
          textures.set(n, t);
        }),
      );
      kit = { profile: extractProfile(tile), end, dirt: extractRibbon(dirt), textures };
    } catch (e) {
      console.warn('Road kit failed to load; roads are not drawn', e);
    }
  })();
  return loading;
}

/** The loaded kit, or null (not loaded, or failed). */
export function roadKit(): RoadKit | null {
  return kit;
}

/** A scene's meshes as one set of non-indexed triangles in its own space. */
function triangles(scene: { updateMatrixWorld(force?: boolean): void; traverse(cb: (o: unknown) => void): void }): KitMesh {
  scene.updateMatrixWorld(true);
  const pos: number[] = [];
  const uv: number[] = [];
  const nrm: number[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g0 = o.geometry as BufferGeometry;
    const g = (g0.index ? g0.toNonIndexed() : g0.clone()).applyMatrix4(o.matrixWorld);
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nrm.push(...(g.getAttribute('normal').array as Float32Array));
    const t = g.getAttribute('uv');
    if (t) uv.push(...(t.array as Float32Array));
    else uv.push(...new Array((g.getAttribute('position').count * 2) as number).fill(0));
  });
  return { pos, uv, nrm };
}
