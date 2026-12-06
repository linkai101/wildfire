/**
 * Copies the town's models (src/world/town/townManifest.ts) from asset-inbox/
 * into public/models/town/:
 *  - village/<name>.glb from "lowpoly-buildings-village/glb/" as they are;
 *  - kaykit/<name>.gltf + .bin from "KayKit_City_Builder_Bits_1.0_FREE/Assets/gltf/",
 *    plus their one palette texture.
 *
 *   node scripts/import-town.ts
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const inbox = join(root, 'asset-inbox');
const out = join(root, 'public', 'models', 'town');
const SRC = {
  village: join(inbox, 'lowpoly-buildings-village', 'glb'),
  kaykit: join(inbox, 'KayKit_City_Builder_Bits_1.0_FREE', 'Assets', 'gltf'),
};

// The manifest's names and packs, read from its source (it is plain data).
const manifest = readFileSync(join(root, 'src/world/town/townManifest.ts'), 'utf8');
const entries = [...manifest.matchAll(/^\s+(\w+): \{ pack: '(village|kaykit)'/gm)].map((m) => ({ name: m[1], pack: m[2] as 'village' | 'kaykit' }));
if (!entries.length) throw new Error('No models found in townManifest.ts');

for (const dir of ['village', 'kaykit']) mkdirSync(join(out, dir), { recursive: true });
const copy = (from: string, to: string) => {
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  copyFileSync(from, to);
};
const textures = new Set<string>();
for (const { name, pack } of entries) {
  if (pack === 'village') {
    copy(join(SRC.village, `${name}.glb`), join(out, 'village', `${name}.glb`));
  } else {
    const gltf = JSON.parse(readFileSync(join(SRC.kaykit, `${name}.gltf`), 'utf8'));
    for (const b of gltf.buffers ?? []) copy(join(SRC.kaykit, b.uri), join(out, 'kaykit', b.uri));
    for (const im of gltf.images ?? []) textures.add(im.uri);
    copy(join(SRC.kaykit, `${name}.gltf`), join(out, 'kaykit', `${name}.gltf`));
  }
}
for (const t of textures) copy(join(SRC.kaykit, t), join(out, 'kaykit', t));
console.log(`Copied ${entries.length} models and ${textures.size} texture(s) into public/models/town/`);
