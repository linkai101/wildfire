# Wildfire

A narrative-driven firefighting game, played in first person in the browser, set in the hills around a small California town: a lookout tower above the trees, the town and its fire station, and the fire line.

The look is painterly and nearly textureless: golden-hour light, coloured fog, layered ridgelines and violet shadows, with almost nothing on screen.

> **Status: early prototype.** The world, the tools and the firefighting systems are playable, and so is the start of the story: the prologue, orientation at the fire station, The Trail and First Smoke.

## What's in it

- **One world** with three areas, all built together, so the landmarks see each other.
  - **Trail**: a trailhead lot, a trail winding up a forested hill to the lookout tower, and the lake.
  - **Town**: Main Street with its stores and the fire station (a two-bay hall you can walk into, the engine's home) with a small training ground beside it (a hydrant, a burn pit, a drill tower), a church and the water tower, residential streets and cul-de-sacs, and a farm road out to the barn.
  - **Fire Camp**: a fire road off the highway, past log cabins, to a landing below the fire.
- **The lookout tower**: climb up and walk round the catwalk and furnished cab.
- **Wildfire**: authored fires that burn, smoulder and scar the ground and trees, with smoke columns, embers and haze.
- **A fire engine** you can drive in third person, with a hose to put out spot fires (straight stream or fog) and a suction hose to refill the tank from the lake.
- **The story so far**: a prologue told in words on a field of color, with a few choices; Orientation, your first morning at the fire station with Captain Hank (who knows who you are, and what the town is up against: a thin crew, no rain since August, and seventy degrees in December) until the call that the fire cameras are down; The Trail, the hike up to the lookout with Hank on the radio; and First Smoke, your first evening in the tower.
- **Fire on the Hill**, an extra outside the story: free roam at the fire camp with the engine, the landing cabin and the hill above it on fire.
- Six times of day (morning to night, plus a smoky orange sky).

## Getting started

Needs Node.js 23.6 or newer (the scripts run TypeScript directly).

```sh
npm install
npm run dev          # http://localhost:5173
```

Other scripts:

```sh
npm run build        # typecheck and build into dist/
npm run typecheck
npm run test         # unit tests (Vitest)
npm run shots        # screenshots of every map into screenshots/ (Playwright)
```

## Controls

| Action | Key |
| --- | --- |
| Start / look | pick from the main menu (Continue, Chapters, Free roam), then the mouse |
| Walk / hurry | WASD or arrows (not while answers show) / hold Shift |
| Use (talk to someone, climb the tower, the engine's hose, suction intake and door) | E when its prompt shows |
| Spray the hose / switch stream and fog | hold left mouse / R or right mouse |
| Drive / reverse, steer | W / S, A / D (mouse looks round) |
| Get out of the engine | E, when nearly stopped |
| Dialog and pages: continue / answer | Space / up and down arrows to pick an answer, then Space |
| Hide or show the minimap (free roam only) | M |
| Pause (chapters, free roam, settings and controls, back to the main menu) | Esc |

Add `?debug=1` to the URL for developer tools: H opens the debug panel (time of day, fire scenes, placing the fire engine), F3 shows stats, and backquote toggles free flight. Other options, such as `?preset=dusk`, are listed in [docs/dev-tools.md](docs/dev-tools.md).

Scenes are edited in the scene editor: run `npm run dev` and open `/?edit` (or `/?edit=trail`). See [docs/story.md](docs/story.md#the-scene-editor).

## Project layout

```
src/
  art/        sky, fog, lighting, post-processing, the stylised material
  core/       game loop, input, events, interactions
  world/      terrain, water, trees and plants, roads, buildings, models
  player/     movement and camera
  fire/       wildfire state and rendering
  vehicles/   the fire engine and driving
  hose/       hose, nozzle and water
  story/      scenes and missions, the radio, campaign progress
  editor/     the scene editor (dev only)
  data/       world.json (the whole world: its areas and everything in them), scenes/, art presets, fire scenes
scripts/      world generator, model importers, screenshot harness
tests/        unit tests
docs/         technical documentation
reference/    mood-board images
```

Built with [Three.js](https://threejs.org), [Rapier](https://rapier.rs) physics, [postprocessing](https://github.com/pmndrs/postprocessing) and Vite. It deploys as a static site (Vercel).

## Documentation

Technical documentation for each system is in [`docs/`](docs/); [docs/roadmap.md](docs/roadmap.md) lists what comes next. `CLAUDE.md` holds the working rules for AI coding agents.

## Credits and licences

The terrain, sky, water, fire, lookout tower and fire engine are original and procedural. Trees, plants and rocks are the Stylized Nature MegaKit by Quaternius (CC0); the town's stores, street furniture and cars are KayKit City Builder Bits by Kay Lousberg (CC0). Some other model packs (village buildings, cartoon office and food, modular roads, a log cabin) are used under their own licences, which do not allow redistributing the files on their own. See [`public/models/CREDITS.md`](public/models/CREDITS.md) before reusing any model.

The game's font is KC Leisure Park by Kern Club (a commercial desktop licence, not redistributable: see `public/fonts/CREDITS.md`), with Kulim Park (SIL Open Font License) for the characters it lacks and in the developer tools. This is an independent project, not affiliated with Firewatch or its makers.
