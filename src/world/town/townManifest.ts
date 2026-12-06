/**
 * The town's imported models (public/models/town/, copied there by
 * scripts/import-town.ts). Pure: no Three.js.
 *
 *  - `village`: "Low-poly Buildings & Village" pack (GLB, metres, baked vertex
 *    colours): the suburb houses, the church and the barn.
 *  - `kaykit`: KayKit City Builder Bits (CC0, glTF with one palette texture,
 *    about 1 unit = `config.town.kaykitScale` metres): the main street's
 *    stores, street furniture and parked cars.
 *
 * Every model faces +Z (its front door, porch or shop window), origin at the
 * base. A `model` prop places one: `{ "type": "model", "params": { "model": "cottage_red" } }`.
 */

export type TownPack = 'village' | 'kaykit';
/** What a model is: buildings block the player with their footprint box, small props with a post, cars with their body. */
export type TownModelKind = 'house' | 'store' | 'civic' | 'streetProp' | 'car';

export interface TownModelDef {
  pack: TownPack;
  kind: TownModelKind;
  /** Editor label. */
  label: string;
}

export const townModels: Record<string, TownModelDef> = {
  // Suburb houses (village pack).
  cottage_red: { pack: 'village', kind: 'house', label: 'Cottage, red' },
  cottage_blue: { pack: 'village', kind: 'house', label: 'Cottage, blue' },
  cottage_yellow: { pack: 'village', kind: 'house', label: 'Cottage, yellow' },
  cottage_stone: { pack: 'village', kind: 'house', label: 'Cottage, stone' },
  cottage_dormer: { pack: 'village', kind: 'house', label: 'Cottage with dormers' },
  cottage_yellow_dormer: { pack: 'village', kind: 'house', label: 'Cottage with dormers, yellow' },
  cottage_green_porch: { pack: 'village', kind: 'house', label: 'Cottage with porch, green' },
  cottage_teal_porch: { pack: 'village', kind: 'house', label: 'Cottage with porch, teal' },
  cottage_stone_porch: { pack: 'village', kind: 'house', label: 'Cottage with porch, stone' },
  townhouse_blue: { pack: 'village', kind: 'house', label: 'Townhouse, blue' },
  townhouse_brick: { pack: 'village', kind: 'house', label: 'Townhouse, brick' },
  church: { pack: 'village', kind: 'civic', label: 'Church' },
  barn: { pack: 'village', kind: 'civic', label: 'Barn' },
  // Main street stores (KayKit).
  building_A_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store A (2 storeys)' },
  building_B_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store B (2 storeys)' },
  building_C_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store C (3 storeys)' },
  building_D_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store D (3 storeys)' },
  building_E_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store E (3 storeys)' },
  building_F_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store F (3 storeys)' },
  building_G_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store G (3 storeys)' },
  building_H_withoutBase: { pack: 'kaykit', kind: 'store', label: 'Store H (4 storeys)' },
  watertower: { pack: 'kaykit', kind: 'civic', label: 'Water tower' },
  // Street furniture and cars (KayKit).
  streetlight: { pack: 'kaykit', kind: 'streetProp', label: 'Street light' },
  bench: { pack: 'kaykit', kind: 'streetProp', label: 'Bench' },
  firehydrant: { pack: 'kaykit', kind: 'streetProp', label: 'Fire hydrant' },
  trash_A: { pack: 'kaykit', kind: 'streetProp', label: 'Trash can' },
  dumpster: { pack: 'kaykit', kind: 'streetProp', label: 'Dumpster' },
  box_A: { pack: 'kaykit', kind: 'streetProp', label: 'Crate' },
  bush: { pack: 'kaykit', kind: 'streetProp', label: 'Planter' },
  trafficlight_C: { pack: 'kaykit', kind: 'streetProp', label: 'Traffic light' },
  car_sedan: { pack: 'kaykit', kind: 'car', label: 'Car, sedan' },
  car_hatchback: { pack: 'kaykit', kind: 'car', label: 'Car, hatchback' },
  car_stationwagon: { pack: 'kaykit', kind: 'car', label: 'Car, station wagon' },
};

/** The models of a kind, in manifest order. */
export const townModelsOf = (kind: TownModelKind): string[] => Object.keys(townModels).filter((k) => townModels[k].kind === kind);

/** Served path of a model under public/models/town/. */
export const townModelFile = (name: string): string => (townModels[name]?.pack === 'kaykit' ? `kaykit/${name}.gltf` : `village/${name}.glb`);
