/**
 * Copies the road pieces and textures the game uses from the "Modular Roads"
 * packs in asset-inbox/ into public/models/roads/ (see src/world/roadKit.ts):
 *  - Base: the straight tile (its cross-section is bent along every paved
 *    road), the dead end, and their textures;
 *  - Dirt roads: the straight dirt tile (its cross-section is bent along every
 *    unpaved road with a `look`) and the textures the looks use
 *    (config.roads.dirt.looks);
 *  - Parking: the textures of the parking lot's stalls and its accessible
 *    stall (config.roads.parking).
 *
 *   node scripts/import-roads.ts
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../src/config.ts';

const root = new URL('..', import.meta.url).pathname;
const inbox = join(root, 'asset-inbox');
const base = join(inbox, '[FREE] Modular Roads - Base', 'PLUS');
const dirt = join(inbox, '[PLUS] Modular Roads - Dirt roads', 'PLUS');
const parking = join(inbox, '[PLUS] Modular Roads - Parking', 'PLUS');
const out = join(root, 'public', 'models', 'roads');

/** [from, to] pairs, `to` under public/models/roads/. */
const files: [string, string][] = [
  ...['Road1', 'Road6_End'].map((m): [string, string] => [join(base, 'gltf', `${m}.glb`), `${m}.glb`]),
  ...[...new Set(Object.values(config.roads.textures))].map((t): [string, string] => [join(base, `${t}.png`), `${t}.png`]),
  [join(dirt, 'gltf', `${config.roads.dirt.tile}.glb`), `${config.roads.dirt.tile}.glb`],
  ...[...new Set(Object.values(config.roads.dirt.looks).map((l) => l.texture))].map((t): [string, string] => [join(dirt, `${t}.png`), `${t}.png`]),
  ...[...new Set([config.roads.parking.texture, config.roads.parking.accessible.texture])].map((t): [string, string] => [join(parking, `${t}.png`), `${t}.png`]),
];

mkdirSync(out, { recursive: true });
for (const [from, to] of files) {
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  copyFileSync(from, join(out, to));
}
console.log(`Copied ${files.length} road pieces and textures into public/models/roads/`);
