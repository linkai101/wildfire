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
| [docs/story.md](docs/story.md) | scenes and missions, the radio and subtitles, campaign progress, the scene menu, the Trail |
| [docs/roadmap.md](docs/roadmap.md) | what is not built yet and how it should fit |

## Current state

Built: art pipeline and six time-of-day presets; one world (`src/data/world.json`), built whole, with three areas (`trail` "Trail", `town`, `fire-camp` "Fire Camp") inside one barrier the player walks freely (bounds swappable at runtime with `Game.setBounds`), starting at the Trail, with the near terrain built in a worker around the camera; Low / Medium / High graphics levels (Low by default); walking and sprint with Rapier (no jumping); the lookout tower with E interactions and its fire finder (an instrument to take a smoke's bearing); authored wildfire; a lake dropped by drought (a dried bed and a bleached ring below its old shore, a stranded dock and gauge; the engine drives down the bed to draft); a drivable fire engine with hose, nozzle and drafting (from the lake or a portable tank); the town's fire station (a walkable two-bay hall where the engine lives, the crew's quarters, a hose tower) and its training ground (driving pad with a cone slalom, drafting tank, hydrant, burn pit with a burn prop, drill tower), where the recruit's opening scenes and orientation will go. There is no world editor: the world is authored in `scripts/build-world.ts`. Sound is off (`config.audio.enabled`).

Story: a scene framework (`src/story/`): scenes and missions as data files (waypoints the player goes through, each walked, free, a cut or the end, with conversations, waits, look cues, bounds and hints) in campaign order, a radio with subtitles and choices, free waypoints with goals (use an interaction, look at something, take a fire finder reading, wait), a scene's world state (time of day with blends, fire, engine, locked interactions; set at the start and per waypoint), hints (a beacon and motes where to go, a small glow for something close by indoors, a pointer at the screen edge), guided walks (the player led from waypoint to waypoint along a path, the view aimed), a scene editor (`?edit`, dev only, laid out like a design tool in floating panels: waypoints in order on the left, the selection's properties on the right, an Add menu, a top-down map to drag and zoom with the pins on it, a player view at each waypoint to aim its look, each waypoint's dialog edited in place, play from any waypoint, save), campaign progress saved in localStorage, and a Scenes list in the pause menu that switches in place (scenes are built out of order). A scene's end says what follows (`next`: a scene, straight on or after a fade; or free roam). The first two missions are built: The Trail, whose climb up the tower runs straight on into First Smoke (settle into the cab, Dani spots smoke at dusk and calls it in, takes its bearing with the fire finder).

Not built: activities that set bounds; trigger volumes, a sequencer, a cinematic camera, actors, a world clock; ambience audio. See `docs/roadmap.md`.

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
- **Story:** scenes are data files in `src/data/scenes/` (listed in `src/story/scenes/index.ts`), played by `src/story/sceneScript.ts` through `SceneContext` only; the scene format and runner, the radio, path progress and campaign logic are pure and tested. Save scene files through `formatScene`. Fit scenes to the world (their waypoints) with tests, as the Trail does.
- **Visual work is not done** until you have run `npm run shots` (use `--map`, `--only`, `--fire`, `--engine` to narrow it) and looked at the screenshots next to `reference/`.
- **Maps and data:** `world.json` (every area in it) is validated at load and by `build-world`. For props and markers, `position[1]` is a height above the ground. Change layout in `scripts/build-world.ts`, then regenerate, rather than hand-editing `world.json`.
- Small, reviewable commits. Keep the docs current: `README.md` only for what a human player or contributor needs, `docs/` for the rest.

## Reference

- `reference/`: mood-board images (Firewatch screenshots for the look, the MegaKit previews for kit models). Compare shots against them.
- `src/data/backups/level-original.json`: the single-map world from before the split into three maps.
