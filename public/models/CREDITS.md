# Model credits

## `kit/`: Stylized Nature MegaKit (Standard)

- Author: Quaternius (https://quaternius.com)
- Licence: CC0 1.0 Universal (public domain dedication)
- Imported with `node scripts/import-kit.ts` from the kit's `glTF/` and `Textures/` folders. Texture references are removed from the glTF files. The game colours the models from its own palette and loads only the leaf, needle and petal cut-out textures, downscaled.

## `town/kaykit/`: KayKit City Builder Bits 1.0 (free)

- Author: Kay Lousberg (https://www.kaylousberg.com)
- Licence: CC0 1.0 Universal (public domain dedication)
- The stores, street furniture and cars. Copied as they are with `node scripts/import-town.ts`; the game bakes the palette texture into vertex colours at load.

## `town/village/`: Low-poly Buildings & Village pack

- Licence (from the pack's README): commercial use allowed in your projects; no reselling or redistributing the files. **Not CC0**: used at the project owner's request. Do not publish these files on their own, for example in a public repository.
- The suburb houses, the church and the barn. Copied as they are (GLB with vertex colours) with `node scripts/import-town.ts`.

## `roads/`: Modular Roads - Base (free)

- Licence: **none stated**. The pack came without a licence file. It is used at the project owner's request. Do not publish these files on their own, for example in a public repository, until its licence is confirmed.
- Every paved road: the straight tile (`Road1`), whose cross-section the game bends along each road, the dead end (`Road6_End`) and their textures. Copied as they are with `node scripts/import-roads.ts`.
