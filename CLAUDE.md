# Wildfire: agent guide

A narrative-driven firefighting game in the browser: first person, Three.js + TypeScript (strict) + Vite, Rapier physics. The look is painterly and nearly textureless (golden hour, coloured fog, layered ridgelines, violet shadows) after the feel of Firewatch, with none of its assets. `README.md` is for human readers; the detail you need is in `docs/`.

## Where things are documented

Read the doc for the area you are touching before changing it, and update it in the same commit.

| Doc | Covers |
| --- | --- |
| [docs/dev-tools.md](docs/dev-tools.md) | scripts, `npm run shots` options, debug keys, routes, query strings, debug panel |
| [docs/look.md](docs/look.md) | art target, stylised material, sky, fog, ridgelines, post, lighting |
| [docs/world.md](docs/world.md) | terrain, lake, vegetation and LODs, grass, ground cover, roads, kit and town models, asset inbox |
| [docs/maps.md](docs/maps.md) | the world document and its three areas, play areas, the barrier and bounds, where detail goes, `build-world.ts`, level data, lookout tower, interactions, adding a prop type |
| [docs/gameplay.md](docs/gameplay.md) | movement and physics, wildfire, fire engine, driving, hoses and drafting |
| [docs/performance.md](docs/performance.md) | budget, measurements, profiling, levers |
| [docs/roadmap.md](docs/roadmap.md) | what is not built yet (narrative scaffolding is next) and how it should fit |

## Current state

Built: art pipeline and six time-of-day presets; one world (`src/data/world.json`), built whole, with three areas (`trail` "Trail", `town`, `fire-camp` "Fire Camp") inside one barrier the player walks freely (bounds swappable at runtime with `Game.setBounds`), starting at the Trail, with the near terrain built in a worker around the camera; Low / Medium / High graphics levels (Low by default); walking, sprint and jump with Rapier; the lookout tower with E interactions; authored wildfire; a drivable fire engine with hose, nozzle and lake drafting. There is no world editor: the world is authored in `scripts/build-world.ts`. Sound is off (`config.audio.enabled`).

Not built: activities that set bounds (next, see `docs/roadmap.md`); narrative scaffolding (state/save, trigger enter/exit, sequencer, cinematic camera, actors, dialogue, subtitles, world clock, dev fixtures), ambience audio. See `docs/roadmap.md`.

## Commands

- `npm run dev`, `npm run build`, `npm run typecheck`, `npm run test`, `npm run shots` must always work.
- `node scripts/build-world.ts [--check]` regenerates `src/data/world.json` (the whole world, its three areas included) and `scripts/shot-views.json` from code.
- `node scripts/import-kit.ts`, `import-town.ts`, `import-roads.ts` copy models from `asset-inbox/` into `public/models/`.
- `node scripts/profile-fly.ts` profiles a headless fly-through.

## Hard rules

- **Dependencies:** runtime `three`, `@dimforge/rapier3d-compat`, `postprocessing`, `lil-gui`; dev `@types/three`, `vite`, `typescript`, `vitest`, `playwright`. Ask before adding anything else. No React, no engine, no state libraries.
- **Assets:** never copy or trace Firewatch assets, Olly Moss's artwork, logos, names or character designs. Prefer original, procedural or CC0. Some imported packs are not CC0 and are used at the owner's request: record every kit's source and licence in `public/models/CREDITS.md`, and ask before adding another non-CC0 pack. Do not publish those files on their own.
- **Pure logic** (event bus, input contexts, state, validators, layout and maths modules, and later the sequencer and dialogue graph) imports nothing from Three.js and has tests in `tests/`.
- **Tunables:** every art or feel number lives in `src/config.ts`, `src/art/` or `src/data/art-presets.json`. No magic numbers in systems. The debug panel (`?debug=1`, then H) exposes a curated subset; add entries to its `SETTINGS` list when a value needs live tuning.
- **No HUD.** Only the interact prompt and the short controls hint (hose, driving) appear in play.
- **No story content.** Dev fixtures go in `src/data/dev-fixtures/` and load only with `?dev=1`.
- **Visual work is not done** until you have run `npm run shots` (use `--map`, `--only`, `--fire`, `--engine` to narrow it) and looked at the screenshots next to `reference/`.
- **Maps and data:** `world.json` (every area in it) is validated at load and by `build-world`. For props and markers, `position[1]` is a height above the ground. Change layout in `scripts/build-world.ts`, then regenerate, rather than hand-editing `world.json`.
- Small, reviewable commits. Keep the docs current: `README.md` only for what a human player or contributor needs, `docs/` for the rest.

## Reference

- `reference/`: mood-board images (Firewatch screenshots for the look, the MegaKit previews for kit models). Compare shots against them.
- `src/data/backups/level-original.json`: the single-map world from before the split into three maps.
