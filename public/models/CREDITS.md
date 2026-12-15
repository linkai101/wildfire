# Model credits

## `kit/`: Stylized Nature MegaKit (Standard)

- Author: Quaternius (https://quaternius.com)
- Licence: CC0 1.0 Universal (public domain dedication)
- Imported with `node scripts/import-kit.ts` from the kit's `glTF/` and `Textures/` folders. Texture references are removed from the glTF files. The game colours the models from its own palette and loads only the leaf, needle and petal cut-out textures, downscaled.

## `town/kaykit/`: KayKit City Builder Bits 1.0 (free)

- Author: Kay Lousberg (https://www.kaylousberg.com)
- Licence: CC0 1.0 Universal (public domain dedication)
- The stores, street furniture and cars. Copied as they are with `node scripts/import-town.ts`; the game bakes the palette texture into vertex colours at load.

## `town/furniture/`: KayKit Furniture Bits 1.0 (free)

- Author: Kay Lousberg (https://www.kaylousberg.com)
- Licence: CC0 1.0 Universal (public domain dedication)
- The lookout cab's single bed (`bed_single_A`). Copied as it is with `node scripts/import-town.ts`; the game bakes the palette texture into vertex colours at load.

## `town/village/`: Low-poly Buildings & Village pack

- Licence (from the pack's README): commercial use allowed in your projects; no reselling or redistributing the files. **Not CC0**: used at the project owner's request. Do not publish these files on their own, for example in a public repository.
- The suburb houses, the church and the barn. Copied as they are (GLB with vertex colours) with `node scripts/import-town.ts`.

## `town/christmas/`: Christmas - Cartoon Christmas Pack (Free)

- Licence (from the pack's README): use in personal or commercial projects and change them freely; credit not required; no reselling or sharing the files themselves, on their own or in another pack or library. **Not CC0**: used at the project owner's request. Do not publish these files on their own, for example in a public repository.
- Christmas decorations for the town and the fire station: the tree, three presents, the wreath, the garland, a stocking, and cookies and milk (none of the pack's snowy ones: no snow has fallen). Copied as they are (FBX, the palette, and the tree's bough and bark images) with `node scripts/import-town.ts`; the game bakes the palette into vertex colours at load, and draws the tree's boughs and trunk with their own images through the town atlas.

## `town/office/`: Office - Cartoon Office Pack (Free)

- Licence (from the pack's README): use in personal or commercial projects and change them freely; credit not required; no reselling or sharing the files themselves, on their own or in another pack or library. **Not CC0**: used at the project owner's request. Do not publish these files on their own, for example in a public repository.
- The lookout cab's desk, chair, lamp, phone, paper stack, filing cabinet, water cooler, tall plant and bin (the wall clock and mug are imported but not placed). Copied as they are (FBX and the atlas) with `node scripts/import-town.ts`; the game bakes the atlas into vertex colours at load.

## `roads/`: Modular Roads - Base (free)

- Licence: **none stated**. The pack came without a licence file. It is used at the project owner's request. Do not publish these files on their own, for example in a public repository, until its licence is confirmed.
- Every paved road: the straight tile (`Road1`), whose cross-section the game bends along each road, the dead end (`Road6_End`) and their textures. Copied as they are with `node scripts/import-roads.ts`.

## `roads/` (dirt and parking) and `town/signs/`, `town/parking/`, `town/dirt/`: Modular Roads PLUS packs (Dirt roads, Parking, Road Signs)

- Author: Atomic Realm (https://atomicrealm.itch.io)
- Licence (from each pack's `2. License.png`): use and edit in commercial and non-commercial projects; no repackaging, reselling or redistributing the assets, however much they are modified. **Not CC0**: used at the project owner's request. Do not publish these files on their own, for example in a public repository.
- Dirt roads: the straight tile (`Dirt_Road_1_6m`), whose cross-section the game sweeps along each unpaved road and the lookout trail, three of its textures (`Texture_1` plain dirt, `Texture_2` pebbly dirt, `Texture_4` grassy two-track) and the log fence (the lot barriers and the trail fences). Parking: the stall texture (`Road7_B`), the accessible-stall symbol (from `Road5_Shoulder3_B`), the pay station and the bin. Road Signs: the stop, speed limit, rough road and dead end plates and the post. Copied as they are with `node scripts/import-roads.ts` and `node scripts/import-town.ts`; the game packs the props' textures into one atlas at load.

## `town/cabin/`: log cabin

- Licence: **none stated**. The model came without a licence file (its README only says to use the model and not its textures). It is used at the project owner's request. Do not publish this file on its own, for example in a public repository, until its licence is confirmed.
- The two cabins at the fire camp. The FBX is copied as it is with `node scripts/import-town.ts`; its textures are not imported. The game colours it flat by part (`config.town.logCabin`).
