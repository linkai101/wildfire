/**
 * Copies the town's models (src/world/town/townManifest.ts) from asset-inbox/
 * into public/models/town/:
 *  - village/<name>.glb from "lowpoly-buildings-village/glb/" as they are;
 *  - kaykit/<name>.gltf + .bin from "KayKit_City_Builder_Bits_1.0_FREE/Assets/gltf/",
 *    plus their one palette texture; furniture/<file>.gltf + .bin likewise from
 *    "KayKit_Furniture_Bits_1.0_FREE/Assets/gltf/";
 *  - office/<file>.fbx from "Cartoon_Office_Pack_Free/Individual/<file>/" and
 *    food/<file>.fbx from "Cartoon_Food_Pack_Free/Individual/<file>/" (the plain
 *    versions, not the _Outline ones), plus each pack's palette atlas; likewise
 *    christmas/<file>.fbx from "Cartoon_Christmas_Pack_Free/Individual/<file>/",
 *    with its palette and the tree's bough and bark images;
 *  - signs/, parking/, dirt/<file>.glb from the "Modular Roads" add-on packs
 *    (Road Signs, Parking, Dirt roads), textures embedded, plus any `texture`
 *    variant PNG and the signs' post (Post1.glb);
 *  - cabin/<name>.fbx from "log_cabin/" (the model only: its textures are not used).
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
  furniture: join(inbox, 'KayKit_Furniture_Bits_1.0_FREE', 'Assets', 'gltf'),
  office: join(inbox, 'Cartoon_Office_Pack_Free'),
  food: join(inbox, 'Cartoon_Food_Pack_Free'),
  christmas: join(inbox, 'Cartoon_Christmas_Pack_Free'),
  signs: join(inbox, '[PLUS] Modular Roads - Road Signs', 'PLUS'),
  parking: join(inbox, '[PLUS] Modular Roads - Parking', 'PLUS'),
  dirt: join(inbox, '[PLUS] Modular Roads - Dirt roads', 'PLUS'),
  cabin: join(inbox, 'log_cabin'),
};
type Pack = keyof typeof SRC;

// The manifest's names and packs, read from its source (it is plain data).
const manifest = readFileSync(join(root, 'src/world/town/townManifest.ts'), 'utf8');
const entries = [...manifest.matchAll(/^\s+(\w+): \{ pack: '(village|kaykit|furniture|office|food|christmas|signs|parking|dirt|cabin)'.*$/gm)].map((m) => ({
  name: m[1],
  pack: m[2] as Pack,
  file: /file: '(\w+)'/.exec(m[0])?.[1] ?? m[1],
  texture: /texture: '(\w+)'/.exec(m[0])?.[1],
}));
if (!entries.length) throw new Error('No models found in townManifest.ts');

for (const dir of Object.keys(SRC)) mkdirSync(join(out, dir), { recursive: true });
const copy = (from: string, to: string) => {
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  copyFileSync(from, to);
};
const textures = new Set<string>();
for (const { name, pack, file, texture } of entries) {
  if (pack === 'signs' || pack === 'parking' || pack === 'dirt') {
    copy(join(SRC[pack], 'gltf', `${file}.glb`), join(out, pack, `${file}.glb`));
    if (texture) copy(join(SRC[pack], `${texture}.png`), join(out, pack, `${texture}.png`));
  } else if (pack === 'office' || pack === 'food' || pack === 'christmas') {
    copy(join(SRC[pack], 'Individual', file, `${file}.fbx`), join(out, pack, `${file}.fbx`));
  } else if (pack === 'cabin') {
    copy(join(SRC.cabin, `${file}.fbx`), join(out, 'cabin', `${file}.fbx`));
  } else if (pack === 'village') {
    copy(join(SRC.village, `${name}.glb`), join(out, 'village', `${name}.glb`));
  } else if (pack === 'furniture') {
    const gltf = JSON.parse(readFileSync(join(SRC.furniture, `${file}.gltf`), 'utf8'));
    for (const b of gltf.buffers ?? []) copy(join(SRC.furniture, b.uri), join(out, 'furniture', b.uri));
    for (const im of gltf.images ?? []) copy(join(SRC.furniture, im.uri), join(out, 'furniture', im.uri));
    copy(join(SRC.furniture, `${file}.gltf`), join(out, 'furniture', `${file}.gltf`));
  } else {
    const gltf = JSON.parse(readFileSync(join(SRC.kaykit, `${name}.gltf`), 'utf8'));
    for (const b of gltf.buffers ?? []) copy(join(SRC.kaykit, b.uri), join(out, 'kaykit', b.uri));
    for (const im of gltf.images ?? []) textures.add(im.uri);
    copy(join(SRC.kaykit, `${name}.gltf`), join(out, 'kaykit', `${name}.gltf`));
  }
}
for (const t of textures) copy(join(SRC.kaykit, t), join(out, 'kaykit', t));
if (entries.some((e) => e.pack === 'office')) copy(join(SRC.office, 'Cartoon_Office_Pack_Atlas.png'), join(out, 'office', 'Cartoon_Office_Pack_Atlas.png'));
if (entries.some((e) => e.pack === 'signs')) copy(join(SRC.signs, 'gltf', 'Post1.glb'), join(out, 'signs', 'Post1.glb'));
if (entries.some((e) => e.pack === 'food')) copy(join(SRC.food, 'Cartoon_Food_Pack_Atlas.png'), join(out, 'food', 'Cartoon_Food_Pack_Atlas.png'));
if (entries.some((e) => e.pack === 'christmas'))
  for (const t of ['Palette', 'Pine_Bough', 'Pine_Bark']) copy(join(SRC.christmas, 'Textures', `Cartoon_Christmas_Pack_${t}.png`), join(out, 'christmas', `Cartoon_Christmas_Pack_${t}.png`));
console.log(`Copied ${entries.length} models and ${textures.size} texture(s) into public/models/town/`);
