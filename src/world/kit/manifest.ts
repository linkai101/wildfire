/**
 * The imported Stylized Nature MegaKit models (public/models/kit/, CC0,
 * Quaternius) and how the game treats each one. Pure data: no Three.js.
 *
 * Level data refers to models by name ("TwistedTree_3") or by set ("oak"),
 * where a set picks a random member per item.
 */

import { hash2 } from '../noise';

/** Drives fade distance, wind, shadows and collision. */
export type KitCategory = 'tree' | 'bush' | 'grass' | 'flower' | 'rock' | 'ground';

export interface KitModelDef {
  category: KitCategory;
  /** Render a kit material under another key (own tint), e.g. bushes vs oak leaves. */
  alias?: Record<string, string>;
  /** Collision: trunk cylinder (radius measured from the bark) or convex hull. */
  collide?: 'trunk' | 'hull';
}

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/** Named sets used by level dressing. */
export const kitSets: Record<string, string[]> = {
  /** Broad, gnarled valley/blue oaks. */
  oak: range('TwistedTree_', 1, 5),
  /** Smaller rounded trees: buckeye, young oaks. */
  broadleaf: range('CommonTree_', 1, 5),
  /** Grey pines: tinted sage, sparse. */
  pine: range('Pine_', 1, 5),
  /** Dead snags. */
  snag: range('DeadTree_', 1, 3),
  /** Chaparral shrubs. */
  chaparral: ['Bush_Common'],
  bushFlowering: ['Bush_Common_Flowers'],
  grassWispy: ['Grass_Wispy_Short', 'Grass_Wispy_Tall'],
  grassTall: ['Grass_Common_Short', 'Grass_Common_Tall'],
  /** Five-petal flowers tinted orange: poppies. Groups listed twice to favour clumps. */
  poppy: ['Flower_3_Group', 'Flower_3_Group', 'Flower_3_Single'],
  /** Purple and yellow: lupine, mule's ears. */
  wildflower: ['Flower_4_Group', 'Flower_4_Group', 'Flower_4_Single'],
  groundcover: ['Plant_1'],
  /** Ground cover near the player (GroundCover.ts), by habitat. */
  clover: ['Clover_1', 'Clover_2'],
  fern: ['Fern_1'],
  plantLeafy: ['Plant_1_Big'],
  mushroom: ['Mushroom_Common'],
  petals: range('Petal_', 1, 5),
  reed: ['Grass_Common_Tall', 'Grass_Wispy_Tall'],
  grassShort: ['Grass_Common_Short', 'Grass_Wispy_Short'],
  granite: range('Rock_Medium_', 1, 3),
  steppingStone: [...range('RockPath_Round_Small_', 1, 3), 'RockPath_Round_Thin'],
  pebble: [...range('Pebble_Round_', 1, 5), ...range('Pebble_Square_', 1, 6)],
};

const def = (category: KitCategory, extra: Partial<KitModelDef> = {}): KitModelDef => ({ category, ...extra });

export const kitModels: Record<string, KitModelDef> = Object.fromEntries([
  ...kitSets.oak.map((n) => [n, def('tree', { collide: 'trunk' })]),
  ...kitSets.broadleaf.map((n) => [n, def('tree', { collide: 'trunk', alias: { Leaves_NormalTree: 'Leaves_Broadleaf' } })]),
  ...kitSets.pine.map((n) => [n, def('tree', { collide: 'trunk', alias: { Bark_NormalTree: 'Bark_Pine' } })]),
  ...kitSets.snag.map((n) => [n, def('tree', { collide: 'trunk' })]),
  ['Bush_Common', def('bush', { alias: { Leaves_TwistedTree: 'Leaves_Chaparral' } })],
  ['Bush_Common_Flowers', def('bush', { alias: { Leaves_NormalTree: 'Leaves_Chaparral' } })],
  ...[...kitSets.grassWispy, ...kitSets.grassTall].map((n) => [n, def('grass')]),
  ...kitSets.poppy.map((n) => [n, def('flower', { alias: { Leaves: 'Leaves_Stem', Flowers: 'Flowers_Poppy' } })]),
  ...kitSets.wildflower.map((n) => [n, def('flower', { alias: { Leaves: 'Leaves_Stem' } })]),
  ...kitSets.groundcover.map((n) => [n, def('ground', { alias: { Leaves: 'Leaves_Stem' } })]),
  ...kitSets.clover.map((n) => [n, def('ground', { alias: { Leaves: 'Leaves_Clover' } })]),
  ['Fern_1', def('grass', { alias: { Leaves: 'Leaves_Fern' } })],
  ['Plant_1_Big', def('grass', { alias: { Leaves: 'Leaves_Stem' } })],
  ['Mushroom_Common', def('ground')],
  ...kitSets.petals.map((n) => [n, def('ground', { alias: { Flowers: 'Petals' } })]),
  ...kitSets.granite.map((n) => [n, def('rock', { collide: 'hull' })]),
  ...[...kitSets.steppingStone, ...kitSets.pebble].map((n) => [n, def('ground')]),
]);

/**
 * Textures (public/models/kit/textures/<file>.png), by kit material. Every
 * other material is a flat palette colour over the kit's baked AO.
 */
export const kitTextures: Record<string, string> = {
  Leaves_TwistedTree: 'Leaves_TwistedTree_C',
  Leaves_NormalTree: 'Leaves_NormalTree_C',
  Leaves_Pine: 'Leaf_Pine_C',
  Flowers: 'Flowers',
  Leaves: 'Leaves',
  Bark_NormalTree: 'Bark_NormalTree',
  Bark_TwistedTree: 'Bark_TwistedTree',
  Bark_DeadTree: 'Bark_DeadTree',
  Rocks: 'Rocks_Diffuse',
  PathRocks: 'PathRocks_Diffuse',
  Mushrooms: 'Mushrooms',
};

/** Kit materials whose texture is a cut-out shape (alpha-tested, two-sided cards). */
export const kitCutouts = new Set(['Leaves_TwistedTree', 'Leaves_NormalTree', 'Leaves_Pine', 'Flowers', 'Leaves']);

/** Kit sets that draw each scattered tree species (Vegetation), near and mid LODs. */
export const vegetationKitSets: Record<string, string[]> = {
  oak: ['oak', 'broadleaf'],
  pine: ['pine'],
  rock: ['granite'],
};

/** Expand set names and model names into model names (unknown names are dropped). */
export function resolveModels(name: string): string[] {
  if (kitSets[name]) return kitSets[name];
  return kitModels[name] ? [name] : [];
}

/**
 * The model a `kit` prop draws: params.model is a model name, or a set name
 * whose member is picked from the prop's rounded position (stable per spot).
 */
export function kitPropModel(p: { position: [number, number, number]; params?: Record<string, unknown> }): string | null {
  const members = resolveModels(String(p.params?.model ?? ''));
  if (members.length === 0) return null;
  return members[hash2(Math.round(p.position[0]), Math.round(p.position[2]), 7) % members.length];
}

/** The style key (config.kit.materials) a model's kit material renders with. */
export function styleKey(model: string, material: string): string {
  return kitModels[model]?.alias?.[material] ?? material;
}
