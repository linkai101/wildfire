/**
 * Loads the town's models (townManifest.ts) once at boot and turns each into
 * one non-indexed, vertex-coloured geometry in metres (Y-up, its lowest point
 * at y = 0, front toward +Z), like the procedural prop builders' output, so they
 * share the stylised prop material and merge into chunked meshes.
 *
 * Village models carry baked vertex colours. KayKit and cartoon-pack models are coloured by
 * one palette texture: each vertex takes the texel under its UV (the faces sit
 * inside flat swatches), converted to linear, so no texture is drawn.
 *
 * The textured packs (road signs, the trailhead's fixtures) keep their
 * textures: every image they use is packed into one atlas (`townAtlas()`), and
 * their geometry carries UVs into it (and white vertex colours), so they all
 * share one textured material and still merge into chunked meshes. A sign is
 * its plate set on the pack's post (config.town.signs).
 */
import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ImageLoader, LoadingManager, Matrix4, Mesh, SRGBColorSpace, Vector3, type Object3D, type Material, type MeshStandardMaterial, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { config } from '../../config';
import { CARTOON_ATLAS, CARTOON_TURN, CARTOON_UNITS_PER_METRE, CHRISTMAS_IMAGES, isCartoonPack, isTexturedPack, keepsPart, SIGN_POST, townModelFile, townModels, townModelTexture } from './townManifest';

export interface TownModel {
  name: string;
  geometry: BufferGeometry;
  /** Bounding box in metres (model space). */
  min: [number, number, number];
  max: [number, number, number];
  /** Carries UVs into the town atlas (draw it with a material mapping `townAtlas()`). */
  textured: boolean;
}

const library = new Map<string, TownModel>();
let atlas: Texture | null = null;
let loading: Promise<void> | null = null;

/** A textured model's triangles in metres (model space) before the atlas: each part with its image. */
interface TexturedPart {
  pos: number[];
  nrm: number[];
  uv: number[];
  image: CanvasImageSource;
}

/** Load every manifest model (once; later calls share the first). A missing file is logged and skipped. */
export function loadTownModels(base = `${import.meta.env.BASE_URL}models/town/`): Promise<void> {
  loading ??= (async () => {
    const loader = new GLTFLoader();
    const fbx = new FBXLoader();
    const pixels = new Map<unknown, ImageData | null>();
    // The cartoon packs' FBX files embed their texture, but it decodes after the model resolves: read each atlas itself.
    const atlases = new Map<string, unknown>();
    await Promise.all(
      (Object.keys(CARTOON_ATLAS) as (keyof typeof CARTOON_ATLAS)[])
        .filter((p) => Object.values(townModels).some((d) => d.pack === p))
        .map(async (p) => atlases.set(p, await new ImageLoader().loadAsync(`${base}${CARTOON_ATLAS[p]}`).catch((e) => (console.warn(`${p} atlas failed to load`, e), null)))),
    );
    const textured = new Map<string, TexturedPart[]>();
    let post: Promise<TexturedPart[]> | null = null;
    const images = new ImageLoader();
    // Cut-out models' own images (the christmas tree's boughs and bark), loaded once each.
    const ownImages = new Map<string, Promise<HTMLImageElement>>();
    const ownImage = (file: string) => {
      if (!ownImages.has(file)) ownImages.set(file, images.loadAsync(`${base}${file}`));
      return ownImages.get(file)!;
    };
    await Promise.all(
      Object.entries(townModels).map(async ([name, def]) => {
        try {
          if (isTexturedPack(def.pack)) {
            const tex = townModelTexture(name);
            const [gltf, image] = await Promise.all([loader.loadAsync(`${base}${townModelFile(name)}`), tex ? images.loadAsync(`${base}${tex}`) : null]);
            let parts = texturedParts(gltf.scene, image);
            if (def.kind === 'sign') {
              post ??= loader.loadAsync(`${base}${SIGN_POST}`).then((g) => texturedParts(g.scene, null));
              parts = onPost(parts, await post);
            }
            textured.set(name, parts);
            return;
          }
          if (def.pack === 'cabin') {
            const group = await cabinLoader().loadAsync(`${base}${townModelFile(name)}`);
            const [across, up] = config.town.logCabin.grow;
            group.scale.set(across, up, across);
            group.rotation.y = config.town.logCabin.turn;
            cabinDoor(group);
            library.set(name, bake(name, group, config.town.logCabin.scale, pixels, null, cabinPaint));
            return;
          }
          if (isCartoonPack(def.pack)) {
            const group = await fbx.loadAsync(`${base}${townModelFile(name)}`);
            group.rotation.y = CARTOON_TURN;
            if (def.cutout) {
              // Drawn through the town atlas with the mesh's own image (leaf cards, cut out by their alpha).
              group.scale.setScalar(1 / CARTOON_UNITS_PER_METRE);
              const palette = atlases.get(def.pack) as HTMLImageElement | null;
              const imageFor = async (mesh: string) => {
                const key = Object.keys(CHRISTMAS_IMAGES).find((k) => mesh.endsWith(k));
                return key ? ownImage(CHRISTMAS_IMAGES[key]) : palette;
              };
              textured.set(name, await cutoutParts(name, group, imageFor));
              return;
            }
            library.set(name, bake(name, group, 1 / CARTOON_UNITS_PER_METRE, pixels, atlases.get(def.pack) ?? null, undefined, { keep: (mesh) => keepsPart(name, mesh), ground: !def.parts }));
            return;
          }
          const gltf = await loader.loadAsync(`${base}${townModelFile(name)}`);
          const scale = def.pack === 'kaykit' ? config.town.kaykitScale : def.pack === 'furniture' ? config.town.furnitureScale : 1;
          library.set(name, bake(name, gltf.scene, scale, pixels));
        } catch (e) {
          console.warn(`Town model ${name} failed to load`, e);
        }
      }),
    );
    if (textured.size) {
      const { texture, place } = buildAtlas([...textured.values()].flatMap((ps) => ps.map((p) => p.image)));
      atlas = texture;
      for (const [name, parts] of textured) library.set(name, finishTextured(name, parts, place));
    }
  })();
  return loading;
}

/** The atlas the textured models' UVs point into, or null (none loaded). */
export function townAtlas(): Texture | null {
  return atlas;
}

/** A loaded model, or undefined (not loaded yet, or unknown). */
export function townModel(name: string): TownModel | undefined {
  return library.get(name);
}

const _v = new Vector3();
const _n = new Vector3();
const _c = new Color();

/** A scene's meshes as triangles in its own space, each mesh with its texture image (or `image` instead). */
function texturedParts(scene: { updateMatrixWorld(force?: boolean): void; traverse(cb: (o: unknown) => void): void }, image: CanvasImageSource | null): TexturedPart[] {
  scene.updateMatrixWorld(true);
  const parts: TexturedPart[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = (o.geometry as BufferGeometry).index ? (o.geometry as BufferGeometry).toNonIndexed() : (o.geometry as BufferGeometry);
    const mat = (Array.isArray(o.material) ? o.material[0] : o.material) as Material & Partial<MeshStandardMaterial>;
    const img = (image ?? mat.map?.image ?? null) as CanvasImageSource | null;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
    if (!img || !t) return;
    const part: TexturedPart = { pos: [], nrm: [], uv: [], image: img };
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      part.pos.push(_v.x, _v.y, _v.z);
      if (n) _n.fromBufferAttribute(n, i).transformDirection(o.matrixWorld);
      else _n.set(0, 1, 0);
      part.nrm.push(_n.x, _n.y, _n.z);
      part.uv.push(t.getX(i), t.getY(i));
    }
    parts.push(part);
  });
  return parts;
}

/**
 * A cut-out model's meshes (those its `parts` keep) as textured parts, each with its own image: FBX texture
 * coordinates turned to glTF's (v = 0 at the image's top, as the atlas reads them), and every triangle drawn from
 * both sides (a leaf card is one quad).
 */
async function cutoutParts(name: string, group: Object3D, imageFor: (mesh: string) => Promise<CanvasImageSource | null>): Promise<TexturedPart[]> {
  group.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  group.traverse((o) => {
    if (o instanceof Mesh && keepsPart(name, o.name)) meshes.push(o);
  });
  const parts: TexturedPart[] = [];
  for (const o of meshes) {
    const image = await imageFor(o.name);
    const g = (o.geometry as BufferGeometry).index ? (o.geometry as BufferGeometry).toNonIndexed() : (o.geometry as BufferGeometry);
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
    if (!image || !t) continue;
    const part: TexturedPart = { pos: [], nrm: [], uv: [], image };
    const put = (i: number, flip: number) => {
      _v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      part.pos.push(_v.x, _v.y, _v.z);
      if (n) _n.fromBufferAttribute(n, i).transformDirection(o.matrixWorld).multiplyScalar(flip);
      else _n.set(0, flip, 0);
      part.nrm.push(_n.x, _n.y, _n.z);
      part.uv.push(t.getX(i), 1 - t.getY(i));
    };
    for (let i = 0; i + 2 < p.count; i += 3) {
      put(i, 1), put(i + 1, 1), put(i + 2, 1);
      put(i, -1), put(i + 2, -1), put(i + 1, -1);
    }
    parts.push(part);
  }
  return parts;
}

/**
 * A sign: its plate (scaled by config.town.signs.plate, its lowest edge at
 * `clearance`) in front of the pack's post, which stands at the origin and
 * stops just under the plate's top.
 */
function onPost(plate: TexturedPart[], post: TexturedPart[]): TexturedPart[] {
  const c = config.town.signs;
  let minY = Infinity, maxY = -Infinity, postTop = 0;
  for (const p of plate) for (let i = 1; i < p.pos.length; i += 3) [minY, maxY] = [Math.min(minY, p.pos[i]), Math.max(maxY, p.pos[i])];
  for (const p of post) for (let i = 1; i < p.pos.length; i += 3) postTop = Math.max(postTop, p.pos[i]);
  const lift = c.clearance - minY * c.plate;
  const k = (lift + maxY * c.plate - c.postBelowTop) / (postTop || 1);
  const out: TexturedPart[] = post.map((p) => ({ ...p, pos: p.pos.map((v, i) => (i % 3 === 1 ? v * k : v)) }));
  for (const p of plate) out.push({ ...p, pos: p.pos.map((v, i) => (i % 3 === 1 ? lift + v * c.plate : i % 3 === 2 ? (v + c.postBehind) * c.plate : v * c.plate)) });
  return out;
}

/**
 * Every image in one canvas, a square cell each (config.town.atlas: the image
 * scaled into the cell inside a gutter of its own stretched edge, so mipmaps
 * do not bleed between cells). `place` maps a UV in an image to the atlas.
 */
function buildAtlas(imgs: CanvasImageSource[]): { texture: Texture; place: (img: CanvasImageSource, u: number, v: number) => [number, number] } {
  const { cell, gutter } = config.town.atlas;
  const unique = [...new Set(imgs)];
  const cols = Math.ceil(Math.sqrt(unique.length));
  let size = 1;
  while (size < cols * cell) size *= 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const slot = new Map<CanvasImageSource, [number, number]>();
  unique.forEach((img, i) => {
    const x = (i % cols) * cell, y = Math.floor(i / cols) * cell;
    g.drawImage(img, x, y, cell, cell);
    g.clearRect(x + gutter, y + gutter, cell - 2 * gutter, cell - 2 * gutter);
    g.drawImage(img, x + gutter, y + gutter, cell - 2 * gutter, cell - 2 * gutter);
    slot.set(img, [x + gutter, y + gutter]);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false; // glTF texture coordinates: v = 0 at the image's top, the canvas's first row
  texture.anisotropy = config.roads.anisotropy;
  const inner = cell - 2 * gutter;
  return {
    texture,
    place: (img, u, v) => {
      const [x, y] = slot.get(img)!;
      return [(x + u * inner) / size, (y + v * inner) / size];
    },
  };
}

/** A textured model's geometry: UVs moved into the atlas, white vertex colours, standing on y = 0. */
function finishTextured(name: string, parts: TexturedPart[], place: (img: CanvasImageSource, u: number, v: number) => [number, number]): TownModel {
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [];
  for (const p of parts) {
    pos.push(...p.pos);
    nrm.push(...p.nrm);
    for (let i = 0; i < p.uv.length; i += 2) uv.push(...place(p.image, p.uv[i], p.uv[i + 1]));
  }
  let minY = Infinity;
  for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
  if (!townModels[name]?.parts) for (let i = 1; i < pos.length; i += 3) pos[i] -= minY;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const b = geometry.boundingBox!;
  return { name, geometry, min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z], textured: true };
}

/** The cabin's FBX names its texture: hand the loader a blank pixel instead (the texture is not used). */
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
function cabinLoader(): FBXLoader {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => (/\.(png|jpe?g|tga|bmp)$/i.test(url) ? BLANK_PNG : url));
  return new FBXLoader(manager);
}

/**
 * The log cabin's front door (config.town.logCabin.door): left shut, swung open into the cabin on its hinge (the
 * door's right edge, seen from outside, at the wall's inner face: its handle is on the left) by `doorSwing` degrees,
 * or taken out of its doorway.
 */
function cabinDoor(group: Object3D): void {
  const c = config.town.logCabin;
  if (c.door === 'shut') return;
  let door: Mesh | null = null;
  group.traverse((o) => {
    if (o instanceof Mesh && /door/i.test(o.name)) door = o;
  });
  if (!door) return;
  const d = door as Mesh;
  // Seen through the doorway: a plank floor inside the walls (the model has none). Its pad keeps the grass out (build-world.ts).
  const [fw, fd, fy] = c.floor;
  const floor = new Mesh(new BoxGeometry(fw, 2, fd).translate(0, fy - 1, 0));
  floor.name = 'cabin_floor';
  group.add(floor);
  if (c.door === 'none') return void d.removeFromParent();
  group.updateMatrixWorld(true);
  const box = new Box3().setFromObject(d);
  const hinge = new Vector3(box.max.x, 0, box.min.z);
  // Into the group's own space: the door's place, swung about the hinge, the group's own transform undone.
  const swing = new Matrix4()
    .makeTranslation(hinge.x, 0, hinge.z)
    .multiply(new Matrix4().makeRotationY((-c.doorSwing * Math.PI) / 180))
    .multiply(new Matrix4().makeTranslation(-hinge.x, 0, -hinge.z));
  const m = group.matrixWorld.clone().invert().multiply(swing).multiply(d.matrixWorld);
  d.geometry = (d.geometry as BufferGeometry).clone().applyMatrix4(m);
  d.removeFromParent();
  d.position.set(0, 0, 0);
  d.rotation.set(0, 0, 0);
  d.scale.set(1, 1, 1);
  group.add(d);
}

/** The log cabin's flat colour for a triangle: by mesh (door, windows), else by where its UVs fall in the texture's layout. */
function cabinPaint(mesh: string, u: number, v: number, out: Color): Color {
  const c = config.town.logCabin;
  const part = /door/i.test(mesh) ? 'door' : /window/i.test(mesh) ? 'window' : /floor/i.test(mesh) ? 'planks' : (c.regions.find((r) => u >= r.box[0] && v >= r.box[1] && u <= r.box[2] && v <= r.box[3])?.part ?? 'logs');
  return out.set(c.colors[part] ?? c.colors.logs).convertSRGBToLinear();
}

/**
 * `atlas`: colour every vertex from this image (by UV) instead of its material's map, in plain white light.
 * `paint`: colour each triangle flat instead, from its mesh's name and the UV at its centre.
 */
function bake(
  name: string,
  scene: { updateMatrixWorld(force?: boolean): void; traverse(cb: (o: unknown) => void): void },
  scale: number,
  pixels: Map<unknown, ImageData | null>,
  atlas: unknown = null,
  paint?: (mesh: string, u: number, v: number, out: Color) => Color,
  opts: { keep?: (mesh: string) => boolean; ground?: boolean } = {},
): TownModel {
  scene.updateMatrixWorld(true);
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  scene.traverse((o) => {
    if (!(o instanceof Mesh) || (opts.keep && !opts.keep(o.name))) return;
    const g = (o.geometry as BufferGeometry).index ? (o.geometry as BufferGeometry).toNonIndexed() : (o.geometry as BufferGeometry);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const vc = g.getAttribute('color');
    const mat = (Array.isArray(o.material) ? o.material[0] : o.material) as Material & Partial<MeshStandardMaterial>;
    const img = paint ? null : atlas ? texels(atlas, pixels) : mat.map ? texels(mat.map.image, pixels) : null;
    const base = atlas ? new Color(1, 1, 1) : (mat.color ?? new Color(1, 1, 1));
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).multiplyScalar(scale);
      pos.push(_v.x, _v.y, _v.z);
      if (n) _n.fromBufferAttribute(n, i).transformDirection(o.matrixWorld);
      else _n.set(0, 1, 0);
      nrm.push(_n.x, _n.y, _n.z);
      if (paint && uv) {
        const t = i - (i % 3);
        paint(o.name, (uv.getX(t) + uv.getX(t + 1) + uv.getX(t + 2)) / 3, (uv.getY(t) + uv.getY(t + 1) + uv.getY(t + 2)) / 3, _c);
        col.push(_c.r, _c.g, _c.b);
        continue;
      }
      if (vc) _c.setRGB(vc.getX(i), vc.getY(i), vc.getZ(i));
      else if (img && uv) {
        const x = Math.min(img.width - 1, Math.max(0, Math.floor(uv.getX(i) * img.width)));
        // glTF puts v = 0 at the image's top; FBX (the cartoon packs, read through `atlas`) at its bottom.
        const v = atlas ? 1 - uv.getY(i) : uv.getY(i);
        const y = Math.min(img.height - 1, Math.max(0, Math.floor(v * img.height)));
        const k = (y * img.width + x) * 4;
        _c.setRGB(img.data[k] / 255, img.data[k + 1] / 255, img.data[k + 2] / 255).convertSRGBToLinear();
      } else _c.setRGB(1, 1, 1);
      _c.multiply(base);
      col.push(_c.r, _c.g, _c.b);
    }
  });
  // Stand every model on y = 0: KayKit cars hang their wheels below the origin and
  // its stores start at the top of the base tile they were cut from.
  // (A model of some of a file's parts keeps them where they are: the parts of one file line up.)
  let minY = Infinity;
  for (let i = 1; i < pos.length; i += 3) minY = Math.min(minY, pos[i]);
  if (opts.ground !== false) for (let i = 1; i < pos.length; i += 3) pos[i] -= minY;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const b = geometry.boundingBox!;
  return { name, geometry, min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z], textured: false };
}

/** The pixels of a texture image (drawn once into a canvas; cached per image). */
function texels(image: unknown, cache: Map<unknown, ImageData | null>): ImageData | null {
  if (cache.has(image)) return cache.get(image)!;
  let data: ImageData | null = null;
  const im = image as { width?: number; height?: number } | null;
  if (im?.width && im.height) {
    const canvas = document.createElement('canvas');
    canvas.width = im.width;
    canvas.height = im.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(image as CanvasImageSource, 0, 0);
      data = ctx.getImageData(0, 0, im.width, im.height);
    }
  }
  cache.set(image, data);
  return data;
}
