/**
 * Copies a curated subset of the Quaternius Stylized Nature MegaKit (CC0) from
 * asset-inbox/ into public/models/kit/.
 *
 * - glTF files are rewritten without image/texture references: the game
 *   loads the textures it needs by kit material name
 *   (src/world/kit/manifest.ts) and tints them from config.kit.
 * - Textures (leaf/petal cut-outs, painted bark and rock) are downscaled
 *   with macOS `sips` (copied as-is elsewhere).
 *
 *   node scripts/import-kit.ts [path-to-kit-folder]
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const kitDir = process.argv[2] ?? join(root, 'asset-inbox', 'Stylized Nature MegaKit[Standard]');
const out = join(root, 'public', 'models', 'kit');

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

const MODELS = [
  ...range('TwistedTree_', 1, 5),
  ...range('CommonTree_', 1, 5),
  ...range('Pine_', 1, 5),
  ...range('DeadTree_', 1, 3),
  'Bush_Common', 'Bush_Common_Flowers',
  'Grass_Wispy_Short', 'Grass_Wispy_Tall', 'Grass_Common_Short', 'Grass_Common_Tall',
  'Flower_3_Group', 'Flower_3_Single', 'Flower_4_Group', 'Flower_4_Single',
  'Plant_1', 'Plant_1_Big', 'Clover_1', 'Clover_2', 'Fern_1', 'Mushroom_Common',
  ...range('Petal_', 1, 5),
  ...range('Rock_Medium_', 1, 3),
  ...range('RockPath_Round_Small_', 1, 3), 'RockPath_Round_Thin',
  ...range('Pebble_Round_', 1, 5), ...range('Pebble_Square_', 1, 6),
];

/** Textures and the size they are stored at. */
const TEXTURES: Record<string, number> = {
  Bark_NormalTree: 512,
  Bark_TwistedTree: 512,
  Bark_DeadTree: 512,
  Rocks_Diffuse: 512,
  PathRocks_Diffuse: 256,
  Leaves_TwistedTree_C: 512,
  Leaves_NormalTree_C: 512,
  Leaf_Pine_C: 512,
  Flowers: 512,
  Leaves: 1024,
  Mushrooms: 256,
};

if (!existsSync(kitDir)) {
  console.error(`Kit not found: ${kitDir}`);
  process.exit(1);
}
mkdirSync(join(out, 'textures'), { recursive: true });

for (const name of MODELS) {
  const src = join(kitDir, 'glTF', `${name}.gltf`);
  const g = JSON.parse(readFileSync(src, 'utf8'));
  for (const m of g.materials ?? []) {
    delete m.normalTexture;
    if (m.pbrMetallicRoughness) delete m.pbrMetallicRoughness.baseColorTexture;
  }
  delete g.textures;
  delete g.images;
  delete g.samplers;
  writeFileSync(join(out, `${name}.gltf`), JSON.stringify(g));
  for (const b of g.buffers) copyFileSync(join(kitDir, 'glTF', b.uri), join(out, b.uri));
}

let haveSips = true;
for (const [name, size] of Object.entries(TEXTURES)) {
  const src = join(kitDir, 'Textures', `${name}.png`);
  const dst = join(out, 'textures', `${name}.png`);
  try {
    if (!haveSips) throw new Error('no sips');
    execFileSync('sips', ['-Z', String(size), src, '--out', dst], { stdio: 'ignore' });
  } catch {
    haveSips = false;
    copyFileSync(src, dst);
  }
}

console.log(`Imported ${MODELS.length} models and ${Object.keys(TEXTURES).length} textures into ${out}`);
if (!haveSips) console.log('sips not available: textures copied at full size.');
