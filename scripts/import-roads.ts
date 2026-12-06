/**
 * Copies the road pieces and textures the game uses from the "Modular Roads"
 * pack in asset-inbox/ into public/models/roads/ (see src/world/roadKit.ts):
 * the straight tile (its cross-section is bent along every paved road), the T
 * junction, the dead end, and their textures.
 *
 *   node scripts/import-roads.ts
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const pack = join(root, 'asset-inbox', '[FREE] Modular Roads - Base', 'PLUS');
const out = join(root, 'public', 'models', 'roads');
const MODELS = ['Road1', 'Road6_End'];
const TEXTURES = ['Road1_B_white', 'Road1_B_dotted_yellow', 'Road6_B'];

mkdirSync(out, { recursive: true });
const copy = (from: string, to: string) => {
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  copyFileSync(from, to);
};
for (const m of MODELS) copy(join(pack, 'gltf', `${m}.glb`), join(out, `${m}.glb`));
for (const t of TEXTURES) copy(join(pack, `${t}.png`), join(out, `${t}.png`));
console.log(`Copied ${MODELS.length} road pieces and ${TEXTURES.length} textures into public/models/roads/`);
