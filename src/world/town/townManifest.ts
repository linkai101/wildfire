/**
 * The town's imported models (public/models/town/, copied there by
 * scripts/import-town.ts). Pure: no Three.js.
 *
 *  - `village`: "Low-poly Buildings & Village" pack (GLB, metres, baked vertex
 *    colours): the suburb houses, the church and the barn.
 *  - `kaykit`: KayKit City Builder Bits (CC0, glTF with one palette texture,
 *    about 1 unit = `config.town.kaykitScale` metres): the main street's
 *    stores, street furniture and parked cars.
 *  - `office`: Cartoon Office Pack (free; FBX in Roblox studs, 4.5 per metre,
 *    fronts toward -X, one palette atlas): furniture for the lookout cab.
 *  - `food`: Cartoon Food Pack (free; same maker and layout as the office
 *    pack): the lookout cab's kitchen, cookware and food.
 *  - `christmas`: Cartoon Christmas Pack (free; same maker and layout): the
 *    town's and the fire station's decorations, none with snow on them (it has
 *    not snowed: December in a drought). The tree comes as two models from one
 *    file: its pot and ornaments (baked from the palette), and its boughs and
 *    trunk, which keep their own images (cut-out leaf cards, drawn through the
 *    town atlas, both sides). Wall things (wreath, garland, stocking) have their
 *    origin on their back, at the bottom.
 *    All three are loaded with three's FBXLoader, scaled to metres and turned to face +Z.
 *  - `signs`, `parking`, `dirt`: Atomic Realm's "Modular Roads" add-on packs
 *    (Road Signs, Parking, Dirt roads; GLB, metres, each with its own texture,
 *    `texture` naming another of the pack's images where wanted). These keep
 *    their textures: TownModels packs them into one atlas (no baking to vertex
 *    colours, which would lose a sign's lettering). A sign is the pack's plate
 *    on the pack's post (config.town.signs).
 *
 *  - `furniture`: KayKit Furniture Bits (CC0, glTF with one palette texture,
 *    about 1 unit = `config.town.furnitureScale` metres): the lookout cab's bed.
 *
 *  - `cabin`: the log cabin (asset-inbox/log_cabin; FBX in centimetres, one
 *    texture we do not use): flat colours by part (config.town.logCabin).
 *
 * Every model faces +Z (its front door, porch, shop window, desk drawers or
 * chair seat), origin at the base. A `model` prop places one: `{ "type": "model", "params": { "model": "cottage_red" } }`.
 */

export type TownPack = 'village' | 'kaykit' | 'furniture' | 'office' | 'food' | 'christmas' | 'signs' | 'parking' | 'dirt' | 'cabin';
/**
 * What a model is: buildings block the player with their footprint box, small
 * props and signs with a post, cars with their body, furniture and fixtures
 * (a bin, a log barrier) with their footprint box; tabletop things (on a desk
 * or cabinet) do not block.
 */
export type TownModelKind = 'house' | 'store' | 'civic' | 'streetProp' | 'sign' | 'fixture' | 'car' | 'furniture' | 'tabletop';


export interface TownModelDef {
  pack: TownPack;
  kind: TownModelKind;
  /** Human-readable name. */
  label: string;
  /** The file's name in its pack, when it differs from the model's. */
  file?: string;
  /** Textured packs: another of the pack's images to use instead of the one in the file (a colour variant). */
  texture?: string;
  /** Only the file's meshes whose names end in one of these ("Body", "Leaves|Trunk"); the model is not stood on y = 0 (its parts stay where they are in the file). */
  parts?: string;
  /** A cartoon pack's model drawn with its meshes' own images (CHRISTMAS_IMAGES), cut out by their alpha and seen from both sides: leaf cards. */
  cutout?: boolean;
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
  // The log cabins at the fire camp.
  log_cabin: { pack: 'cabin', kind: 'house', label: 'Log cabin' },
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
  // Road signs (Modular Roads - Road Signs): the plate, on the pack's post.
  sign_stop: { pack: 'signs', kind: 'sign', label: 'Stop sign', file: 'Sign40' },
  sign_speed_25: { pack: 'signs', kind: 'sign', label: 'Speed limit 25', file: 'Sign51' },
  sign_speed_45: { pack: 'signs', kind: 'sign', label: 'Speed limit 45', file: 'Sign55' },
  sign_rough_road: { pack: 'signs', kind: 'sign', label: 'Rough road', file: 'Sign44' },
  sign_dead_end: { pack: 'signs', kind: 'sign', label: 'Dead end', file: 'Sign43' },
  // Trailhead fixtures (Modular Roads - Parking, Modular Roads - Dirt roads).
  trash_bin: { pack: 'parking', kind: 'fixture', label: 'Trash bin', file: 'WasteBin1', texture: 'WasteBin_512_Texture2' },
  pay_station: { pack: 'parking', kind: 'fixture', label: 'Pay station', file: 'ParkingMachine1', texture: 'ParkingMachine1_Texture1' },
  log_barrier: { pack: 'dirt', kind: 'fixture', label: 'Log barrier', file: 'Log_Fence_1' },
  // Furniture for the lookout cab (office pack).
  office_desk: { pack: 'office', kind: 'furniture', label: 'Desk', file: 'Desk' },
  office_chair: { pack: 'office', kind: 'furniture', label: 'Desk chair', file: 'Office_Chair_Blue' },
  office_cabinet: { pack: 'office', kind: 'furniture', label: 'Filing cabinet', file: 'Filing_Cabinet' },
  office_cooler: { pack: 'office', kind: 'furniture', label: 'Water cooler', file: 'Water_Cooler' },
  office_plant: { pack: 'office', kind: 'furniture', label: 'Potted plant', file: 'Plant_Tall' },
  office_bin: { pack: 'office', kind: 'furniture', label: 'Waste bin', file: 'Trash_Bin' },
  office_lamp: { pack: 'office', kind: 'tabletop', label: 'Desk lamp', file: 'Desk_Lamp' },
  office_phone: { pack: 'office', kind: 'tabletop', label: 'Telephone', file: 'Desk_Phone' },
  office_papers: { pack: 'office', kind: 'tabletop', label: 'Paper stack', file: 'Paper_Stack' },
  office_mug: { pack: 'office', kind: 'tabletop', label: 'Mug', file: 'Mug' },
  office_clock: { pack: 'office', kind: 'tabletop', label: 'Wall clock', file: 'Wall_Clock' },
  // The lookout cab's bed (KayKit Furniture Bits).
  furniture_bed: { pack: 'furniture', kind: 'furniture', label: 'Single bed', file: 'bed_single_A' },
  // The lookout cab's kitchen (food pack).
  kitchen_counter: { pack: 'food', kind: 'furniture', label: 'Kitchen counter', file: 'Counter' },
  kitchen_sink: { pack: 'food', kind: 'furniture', label: 'Counter with sink', file: 'Counter_Sink' },
  kitchen_stove: { pack: 'food', kind: 'furniture', label: 'Stove', file: 'Stove' },
  kitchen_fridge: { pack: 'food', kind: 'furniture', label: 'Fridge', file: 'Fridge' },
  kitchen_table: { pack: 'food', kind: 'furniture', label: 'Kitchen table', file: 'Table' },
  kitchen_chair: { pack: 'food', kind: 'furniture', label: 'Kitchen chair', file: 'Chair' },
  kitchen_crate: { pack: 'food', kind: 'furniture', label: 'Crate', file: 'Crate' },
  kitchen_pot: { pack: 'food', kind: 'tabletop', label: 'Pot', file: 'Pot' },
  kitchen_pan: { pack: 'food', kind: 'tabletop', label: 'Frying pan', file: 'Frying_Pan' },
  kitchen_board: { pack: 'food', kind: 'tabletop', label: 'Cutting board', file: 'Cutting_Board' },
  kitchen_knife: { pack: 'food', kind: 'tabletop', label: "Chef's knife", file: 'Knife_Chef' },
  kitchen_bowl: { pack: 'food', kind: 'tabletop', label: 'Bowl', file: 'Bowl' },
  kitchen_plate: { pack: 'food', kind: 'tabletop', label: 'Plate', file: 'Plate' },
  kitchen_mug: { pack: 'food', kind: 'tabletop', label: 'Coffee mug', file: 'Coffee_Mug' },
  kitchen_bread: { pack: 'food', kind: 'tabletop', label: 'Bread loaf', file: 'Bread_Loaf' },
  kitchen_apple: { pack: 'food', kind: 'tabletop', label: 'Apple', file: 'Apple' },
  kitchen_banana: { pack: 'food', kind: 'tabletop', label: 'Banana', file: 'Banana' },
  kitchen_carrot: { pack: 'food', kind: 'tabletop', label: 'Carrot', file: 'Carrot' },
  kitchen_tomato: { pack: 'food', kind: 'tabletop', label: 'Tomato', file: 'Tomato' },
  kitchen_cheese: { pack: 'food', kind: 'tabletop', label: 'Cheese', file: 'Cheese_Block' },
  kitchen_egg: { pack: 'food', kind: 'tabletop', label: 'Egg', file: 'Egg' },
  // Decorations for the town and the fire station (christmas pack; none of its snowy ones).
  xmas_tree: { pack: 'christmas', kind: 'fixture', label: 'Christmas tree: pot and ornaments', file: 'Christmas_Tree', parts: 'Body' },
  xmas_tree_boughs: { pack: 'christmas', kind: 'tabletop', label: 'Christmas tree: boughs and trunk', file: 'Christmas_Tree', parts: 'Leaves|Trunk', cutout: true },
  xmas_gift_red: { pack: 'christmas', kind: 'fixture', label: 'Present, red', file: 'Gift_Cube_Red' },
  xmas_gift_green: { pack: 'christmas', kind: 'fixture', label: 'Present, tall green', file: 'Gift_Tall_Green' },
  xmas_gift_blue: { pack: 'christmas', kind: 'fixture', label: 'Present, wide blue', file: 'Gift_Wide_Blue' },
  xmas_wreath: { pack: 'christmas', kind: 'tabletop', label: 'Wreath', file: 'Wreath' },
  xmas_garland: { pack: 'christmas', kind: 'tabletop', label: 'Garland (1 m)', file: 'Garland' },
  xmas_stocking: { pack: 'christmas', kind: 'tabletop', label: 'Stocking', file: 'Stocking_Red' },
  xmas_cookies: { pack: 'christmas', kind: 'tabletop', label: 'Cookies and milk', file: 'Cookies_Milk' },
};

/**
 * The cartoon packs (office, food, christmas) share a layout: studs per metre, and the
 * turn (about +Y) that brings their fronts to +Z. The office pack's README says
 * fronts face -X, but as FBXLoader reads them they face +X (checked in the
 * screenshots: a desk's drawers, a chair's seat, a stove's knobs).
 */
export const CARTOON_UNITS_PER_METRE = 4.5;
export const CARTOON_TURN = -Math.PI / 2;
/** Each cartoon pack's palette atlas, under public/models/town/. */
export const CARTOON_ATLAS: Record<'office' | 'food' | 'christmas', string> = {
  office: 'office/Cartoon_Office_Pack_Atlas.png',
  food: 'food/Cartoon_Food_Pack_Atlas.png',
  christmas: 'christmas/Cartoon_Christmas_Pack_Palette.png',
};
export const isCartoonPack = (p: TownPack): p is 'office' | 'food' | 'christmas' => p === 'office' || p === 'food' || p === 'christmas';
/** The christmas pack's own images for a cut-out model's meshes, by the end of the mesh's name (else the palette). */
export const CHRISTMAS_IMAGES: Record<string, string> = {
  Leaves: 'christmas/Cartoon_Christmas_Pack_Pine_Bough.png',
  Trunk: 'christmas/Cartoon_Christmas_Pack_Pine_Bark.png',
};
/** Does a model keep this mesh (its `parts`, by the end of the mesh's name)? */
export const keepsPart = (name: string, mesh: string): boolean => {
  const parts = townModels[name]?.parts;
  return !parts || parts.split('|').some((p) => mesh.endsWith(p));
};
/** Packs whose models keep their own texture (drawn through the town atlas, not baked). */
export const isTexturedPack = (p: TownPack): p is 'signs' | 'parking' | 'dirt' => p === 'signs' || p === 'parking' || p === 'dirt';
/** The post every sign plate stands on (signs pack). */
export const SIGN_POST = 'signs/Post1.glb';

/** A textured model's replacement image, served under public/models/town/ (or undefined: the file's own). */
export const townModelTexture = (name: string): string | undefined => {
  const d = townModels[name];
  return d?.texture && isTexturedPack(d.pack) ? `${d.pack}/${d.texture}.png` : undefined;
};

/** The models of a kind, in manifest order. */
export const townModelsOf = (kind: TownModelKind): string[] => Object.keys(townModels).filter((k) => townModels[k].kind === kind);

/** Served path of a model under public/models/town/. */
export const townModelFile = (name: string): string => {
  const d = townModels[name];
  if (d?.pack === 'kaykit') return `kaykit/${name}.gltf`;
  if (d?.pack === 'furniture') return `furniture/${d.file ?? name}.gltf`;
  if (d && isCartoonPack(d.pack)) return `${d.pack}/${d.file ?? name}.fbx`;
  if (d && isTexturedPack(d.pack)) return `${d.pack}/${d.file ?? name}.glb`;
  if (d?.pack === 'cabin') return `cabin/${d.file ?? name}.fbx`;
  return `village/${name}.glb`;
};
