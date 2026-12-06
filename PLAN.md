# Base 3D game plan: a Firewatch-style first-person forest (Three.js)

A plan for Claude Code to build the **base game**: walking and looking around a Firewatch-style forest, on top of physics and an editable, data-driven environment. It also has the empty hooks (events, triggers, state, a sequencer, a cinematic camera, actors, a dialogue runner) so narrative and animated scenes can be added later without rewrites. Read this whole file, then work through the milestones in order. Do not skip the checkpoints.

## 1. Goal and non-goals

**Goal.** A first-person game in the browser where you walk, sprint and look around a quiet wilderness at golden hour that looks as close to Firewatch as a web build can get. The environment is data-driven and editable in the browser.

**In scope (this build).** Movement, looking, physics (the player; pushable props were removed), the forest environment and its art, a basic level editor, audio ambience, and content-free narrative scaffolding.

**Out of scope (this build).** No tools of any kind: no map, compass, walkie-talkie, rope, axe, hands or viewmodel, and no interaction prompts, carrying, pick-ups or inventory. No story content, voice acting, scripted cutscenes, fire simulation, combat, multiplayer, mobile or gamepad. These are deferred to later builds (see section 8), and the architecture leaves room for them without building them.

**Legal and originality rule.** Mechanics and visual style are fair to emulate. Firewatch's assets are not. Everything (models, textures, sounds, fonts, names, map layout) must be original, procedural or CC0, and never copied or traced from Firewatch, Olly Moss's artwork, or the game's logo and characters. Use placeholder names such as "Lookout Tower 1".

## 2. Fidelity target: what "exactly like Firewatch" means

Research basis: Jane Ng's GDC talks and interviews, and the game's reviews.

**Look (art direction).**
- Hand-painted poster feel in 3D. Firewatch is nearly textureless: colour comes from shapes, gradients and atmosphere, built by 2-3 people on the art side. Colour and silhouette carry everything.
- The **sky is the biggest block of colour** (often half the screen). Warm orange and magenta at the horizon rising to teal and dusty blue. Custom procedural skies.
- **Custom colour fog** that changes hue with distance and gives depth through layered ridgelines, each lighter and less saturated than the one in front.
- **Trees simplify with distance** (custom shader, alpha cutoff and LOD) so far forests read as graphic silhouettes. Close trees are chunky and low-poly.
- Shadows are coloured (violet and teal), never black. Strong rim and edge light from a low sun. Scale is chosen for feel, not realism.
- A colour-grading pass unifies everything.
- Time-of-day presets are part of the look. Firewatch moves through morning, midday, golden hour, dusk, night and a smoke-orange sky across its days. Ship these as presets; default is **golden hour**.

**Feel (movement and camera).**
- First person, slow and deliberate. **No HUD, no health, no minimap, no waypoints.** The screen is just the world.
- Walking is the game: a gentle walk, a sprint, smooth acceleration, a subtle head-bob and breathing sway, footsteps that change with the surface, and small details (a dip on landing).
- Ambient soundscape carries the mood; silence is a feature.

**Where a web build will differ (accept these).** Firewatch's custom Unity tooling (Marmoset Skyshop, custom fog and tree shaders, a streaming world) is replaced by our own Three.js shaders. The map and asset density are smaller. Treat the **art checkpoint (M0)** as the gate for how close we get.

## 3. Stack, tooling, rules

- **Three.js + TypeScript (strict) + Vite + npm.** Desktop browser, keyboard and mouse.
- **Physics: Rapier** (`@dimforge/rapier3d-compat`). Kinematic character controller for the player, sensors for triggers.
- **Post: `postprocessing`** (pmndrs) for bloom, vignette, grain and colour grade in one merged pass.
- **Tuning UI: `lil-gui`.** Tests: **Vitest**. Visual verification: **Playwright** (dev dependency only).
- Allowed runtime deps: `three`, `@types/three`, `@dimforge/rapier3d-compat`, `postprocessing`, `lil-gui`. Ask before adding anything else. No React, no game engine, no state libraries.
- Scripts that must always work: `npm run dev`, `npm run build`, `npm run typecheck`, `npm run test`, `npm run shots`.
- Static deploy (Vercel). `npm run build` must give a working `dist/`.
- Code rules: pure logic (sequencer, state, event bus, validators, dialogue graph) has no Three.js imports so it can be unit-tested. Every tunable lives in `src/config.ts` or `src/art/` and shows up in the tuning panel. No magic numbers in systems. One shared stylised material factory; no one-off materials.

## 4. Architecture

```
CLAUDE.md                  short agent instructions (points here)
PLAN.md                    this file
reference/                 user's mood-board images (look at them when judging art)
public/models/             optional .glb overrides for procedural props
public/audio/              optional audio overrides (placeholders are procedural)
scripts/shots.ts           Playwright screenshot harness
src/
  main.ts                  boot
  config.ts                feel and world tunables
  core/                    Game, FixedLoop, Services, EventBus, Input, GameState, Assets, WorldClock
  physics/                 PhysicsWorld, CharacterBody, colliders, sensors, raycasts, debug draw
  art/                     palette presets, ArtDirector, sky, fog patch, lighting, post, StylisedMaterial, tuning panel
  world/                   HeightSampler, Terrain, Water, Ridgelines, Vegetation, PropRegistry, props/*, Paths
  player/                  PlayerController, CameraRig
  audio/                   AudioBus, Ambience, Footsteps
  ui/                      Subtitles, Fader, PauseMenu (no HUD)
  editor/                  EditMode, gizmos, palette, saving
  narrative/               TriggerVolumes, Sequencer, steps/*, CinematicCamera, Actors, DialogueRunner, SaveGame
  data/                    level.json, art-presets.json, dev-fixtures/ (dev-only test sequence and conversation)
  debug/                   overlay, physics debug lines, free cam
tests/                     Vitest specs
```

**Loop.** Fixed 60 Hz simulation step (physics, player, sequencer), variable-rate render with interpolation of the camera. Pause stops the sim but not the render.

**Services.** One `Services` object (no globals) holds `events`, `input`, `state`, `physics`, `art`, `audio`, `assets`, `clock`. Systems get it in their constructor.

**EventBus.** Typed events, e.g. `player:enterTrigger`, `footstep`, `sequence:started/ended`, `flag:changed`. Narrative code subscribes; gameplay code never calls narrative code directly. This is also where future tools and interactions will publish events.

**GameState.** A serialisable store of flags, counters and the player's position, with `get/set/subscribe` and versioned JSON save/load to localStorage. Future abilities will check flags, so narrative can unlock them later.

**Input.** Action-based (not raw keys), with rebinding data. An **input context stack** (`gameplay`, `menu`, `cinematic`, `editor`) decides which actions are live. Cinematics push `cinematic` to lock the player; pushes and pops must always be balanced.

## 5. Systems

### 5.1 Rendering and art (`src/art/`)

Build this first; it is the point of the project.

- **StylisedMaterial** (extend `MeshLambertMaterial` via `onBeforeCompile`, one factory): vertex colours with gradients, half-Lambert wrap lighting, shadow areas tinted violet-teal by a `shadowTint` uniform (never black), a soft rim term from the sun, the custom fog patch, and an optional wind-sway term driven by a vertex attribute. No image textures.
- **Sky dome:** a shader sphere. 4-stop vertical gradient (horizon, low band, mid, top), large soft sun glow, a few flat painted cloud bands, faint stars that fade in for night. All stops come from the active preset.
- **Fog patch:** the fog colour is the sky gradient sampled along the view direction, so distant geometry matches the sky behind it. Add exp² distance falloff, a height-fog term (valley mist, denser low down), and a `hazeSaturation` that desaturates and lightens far geometry.
- **Ridgelines:** 3-4 backdrop silhouette layers (large mesh strips beyond the playable area), each lighter and less saturated than the one in front. This is the biggest single contributor to the look.
- **Lighting:** one low warm directional sun (10-15 degrees elevation at golden hour) with a 2048 shadow map that follows the player (about 120 m radius, soft PCF), plus a hemisphere light (warm sky above, cool bounce below). No other shadows.
- **Foliage simplification with distance:** three tree LODs (detailed low-poly, simple cone/blob, flat silhouette card) with dithered crossfade, and a vertex shader that flattens normals and shifts toward fog colour at range. Close trees stay chunky and readable.
- **Post** (`postprocessing`): subtle bloom, vignette, fine grain, and a colour grade (lift/gamma/gain, saturation, warm highlights and teal shadows). No SSAO, no depth of field. Keep it cheap.
- **ArtDirector + presets:** `src/data/art-presets.json` holds named presets: `morning`, `midday`, `goldenHour` (default), `dusk`, `night`, `smokeOrange`. A preset sets sun azimuth/elevation/colour, sky stops, hemisphere colours, shadow tint, fog density/haze/height, bloom and grade. `ArtDirector.apply(name, blendSeconds)` interpolates between presets (the sequencer will call this later). Start values are a guide and must be tuned live:
  - golden hour sky: horizon `#F6A55B`, low `#EE8A78`, mid `#B9879B`, top `#5F86A3`; sun glow `#FFC27A`
  - shadow tint `#5A4A7A`; hemisphere sky `#F2B27A`, ground `#4E6A6E`
  - grass `#D9A441` to `#A8742E`; pine `#2F4A3A` to `#4E6B3A` with warm tips; bark `#5A3E2B`; rock `#8A6F63` lit side, `#5C5A78` shadow side
- **Debug panel (required):** `lil-gui`, enabled with `?debug=1`, toggle with `H` (it also holds free fly, the stats overlay and marker jumps). Exposes everything above, plus a "copy preset JSON" button and a preset dropdown that previews each preset live.
- **Biome presets:** the default is a **Firewatch-like pine-and-meadow wilderness** (dense pines, golden meadows, rock outcrops, a lake). A second preset, `californiaFoothills` (scattered oaks, dry golden grass, few pines), is selectable in `level.json` and by a dev query string (`?biome=californiaFoothills`). Same code, different scatter and palette data.

### 5.2 The forest environment (`src/world/`, `src/data/level.json`)

- **One `HeightSampler`** is the single source of truth for ground height (layered noise, plus authored patches such as flattened clearings, trails and a lake basin). The render mesh and the physics collider both read from it so they always agree.
- **Terrain:** about 1000 x 1000 m playable (configurable), built in 100 m chunks with two mesh LODs (about 2 m near, 8 m far) and frustum culling. Smooth rolling forms (not hard facets), vertex-coloured by height, slope and zone (meadow, forest floor, rock, dirt trail). Trails flatten and tint the ground along spline `paths`.
- **Water:** a lake with a flat stylised shader (colour from sky, soft shoreline foam band). Not swimmable: the basin is blocked by an invisible collider below wading depth.
- **Vegetation:** instanced meshes per type per chunk, scattered from `zones` (polygon + density + species mix + seed) plus hand-placed props. Gentle wind sway on foliage. Only trees within about 60 m of the player get trunk colliders (stream them in and out).
- **Prop registry:** each prop `type` has a **procedural builder** that returns a low-poly vertex-coloured mesh plus a collider description. If `public/models/<type>.glb` exists, load that instead (glTF: Y-up, metres, origin at base centre, vertex colours or flat materials, under 2k triangles). Initial types, all scenery: `pine`, `oak`, `rock`, `boulder`, `log`, `stump`, `cabin`, `outhouse`, `fence`, `lookoutTower` (a walkable set piece with stairs, as scenery only), and `smokeColumn` (a distant low-poly puff column, for later narrative).
- **`level.json` schema** (versioned, validated at load by a hand-written validator with clear error messages):

```ts
type Level = {
  version: 1; name: string; biome: 'pineMeadow' | 'californiaFoothills';
  terrain: { size: number; seed: number; patches: Patch[]; lake?: { center: [number,number]; radius: number } };
  paths: { id: string; points: [number,number][]; width: number }[];
  zones: { id: string; polygon: [number,number][]; species: Record<string, number>; density: number; seed: number }[];
  props: { id: string; type: string; position: [number,number,number]; rotationY: number; scale: number; params?: Record<string, unknown> }[];
  markers: { id: string; kind: 'playerSpawn'|'actorSpawn'|'cameraPoint'; position: [number,number,number]; rotationY?: number }[];
  triggers: { id: string; shape: 'box'|'sphere'; position: [number,number,number]; size: number[]; tags: string[] }[];
  defaultArtPreset: string;
};
```

- **Default level:** a hand-authored valley with a lookout tower on a ridge, a meadow, a lake, a trail, rock outcrops, dense pine forest and 3 `vantage` markers (used by the screenshot harness).

### 5.3 Physics, movement and looking (`src/physics/`, `src/player/`)

- **Rapier world** at a fixed 60 Hz. Collision groups: `world`, `player`, `dynamic`, `trigger`.
- **Colliders:** one heightfield collider for terrain (built from `HeightSampler`), cylinders for trunks, boxes/trimeshes for buildings and rocks (use simplified collision shapes, never the render mesh), sensors for triggers.
- **Player body:** capsule radius 0.3 m, total height 1.8 m, eye height 1.65 m, driven by Rapier's `KinematicCharacterController` with: offset 0.01, autostep (max height 0.35 m, min width 0.2 m), max slope climb 50 degrees, min slope slide 55 degrees, snap-to-ground 0.3 m. Gravity applies. No free jump (it exists behind `config.allowJump`, default off, as Firewatch has none).
- **Feel tunables** (`config.ts`, start values, tune by playing): walk 2.2 m/s, sprint 4.5 m/s (Shift), acceleration and deceleration smoothing (about 0.12 s), FOV 70, camera pitch limit +-85 degrees, mouse sensitivity and invert-Y settings, head-bob and breathing sway (small, toggleable), landing dip after falls.
- **Camera rig:** `CameraRig` owns the camera and supports three modes: `player` (default), `cinematic` (driven by the director) and `free` (debug/editor). Switching is a blend over a given time, never a snap.
- **Surface-aware footsteps:** raycast down, read the surface tag (grass, dirt, rock, wood, water-edge) and emit `footstep` events at stride distance. Audio listens.
- **Pushable props:** removed (the crate and log, with the cabin). Bring back rigid bodies only if a later build needs them.
- **Debug:** `F3` toggles an overlay (fps, draw calls, triangles, physics bodies, active trunk colliders) and Rapier debug lines.

### 5.4 Audio (`src/audio/`)

- Web Audio only, behind an `AudioBus` with `ambience`, `sfx` and `music` channels and a master volume. Start audio on first user gesture.
- **Procedural placeholders** so the game has sound with no asset files: filtered-noise wind that varies with height and gusts, a bird/insect layer that follows `WorldClock` and the active preset (day birds, dusk crickets), and surface footsteps (noise bursts shaped per surface).
- Any file in `public/audio/<name>.ogg` overrides the placeholder of the same name.

### 5.5 UI (`src/ui/`)

No HUD. The only 2D elements: `Subtitles` (a line at the bottom, for future dialogue), a `Fader` (fade to/from black or colour, for scene transitions), and a title/pause menu (resume, volume, sensitivity, invert-Y, head-bob on/off). Use a free licensed display font. Crisp, minimal, warm-toned.

### 5.6 Editor (`src/editor/`)

- The editor is a separate route, **`/editor`** (its own HTML entry, `editor.html`), not an in-game key. It shares `src/core/Stage.ts` (renderer, sky, art, world) with the game, so it shows exactly what the game renders.
- **Controls follow Unity's Scene view** (`EditorCamera` on top of `CameraRig` `free` mode). The camera keeps a pivot:
  - right-drag looks, and WASD/Q/E flies while it is held (the wheel then steps through fixed fly speeds);
  - Alt + left-drag orbits; middle-drag (or the Q hand tool) pans;
  - the wheel and Alt + right-drag zoom, clamped to a min/max distance;
  - F or a Hierarchy double-click frames the selection;
  - W/E/R are the move/rotate/scale tools, X switches global/local axes, and Ctrl/Cmd snaps while dragging.
  - The camera stays above the ground, under a height limit and near the playable area.
- **Layout:** Hierarchy (left; the level's entities only), Inspector (right), always-on minimap (bottom right). An **Add** menu opens a grid of every model with rendered thumbnails, by category, plus markers, triggers and area presets; pick one and click the ground. F3 stats sit inside the view.
- **Built (deliberately small):**
  - select, move/rotate/scale (objects follow the terrain as they slide), add, delete, duplicate, undo/redo;
  - an Inspector for names, numbers, model, marker kind, trigger shape and tags, area seed and clear-trees;
  - a time-of-day dropdown;
  - **Save** is manual only (button or Ctrl/Cmd+S; the toolbar shows unsaved changes). It validates, then writes `level.json` through a Vite dev-server endpoint (in production it downloads the file).
- **Decisions:**
  - Undo is snapshot-based (`History` keeps the level JSON before each edit), not a command pattern: the level is small, and snapshots cannot drift from the data. `LevelDoc` is the pure document: entity access by reference, unique ids, change events that say whether the world must rebuild.
  - Hand-placed props are drawn by the editor (`EntityViews`), not the World, so drags are instant. Scatter, clearances and dressing rebuild about 0.6 s after an edit settles.
  - The editor runs no physics. Colliders are built from `level.json` when the game loads, and the game tab reloads on save.
  - The full debug panel stays in the game; the editor has only the time-of-day preset.
  - Single selection only for now (no multi-select or box select).
- **Schema-ready, UI later** (do not build UI now, but never break the data): area layer editing (layers are edited in JSON; new areas start from presets), `zones` density painting, `paths` spline editing, terrain sculpting, lake editing.
- **Next: a Sequences mode** for M3 content, on the same base (a second tab next to World, not a new tool):
  - A sequence is a JSON document (`src/data/sequences/<id>.json`) edited through the same `History` / document pattern.
  - A timeline panel with one track per step family (camera, actors, subtitles and dialogue, art preset, fades, flags).
  - Camera keys are captured from the editor's fly camera ("key here") and shown as frusta along a Catmull-Rom path in the viewport.
  - Actor paths are points dragged on the ground with the same gizmo.
  - Play/scrub previews through the real `Sequencer` and `CinematicCamera`, so what you preview is what the game plays.
  - Sequences refer to markers (`cameraPoint`, `actorSpawn`) and trigger tags by id, so the World mode stays the place where those are placed.

### 5.7 Narrative and animation scaffolding (`src/narrative/`)

Build as **tested, content-free infrastructure**. Dev fixtures live in `src/data/dev-fixtures/` and only load with `?dev=1`; they are examples and tests, not game content.

1. **TriggerVolumes:** Rapier sensors from `level.json` `triggers`, emitting `trigger:enter/exit` with the trigger's tags. One-shot and repeatable modes.
2. **Sequencer** (pure logic, no Three.js imports): runs a `Sequence` (an array of steps defined in TypeScript or JSON) with `start`, `skip`, `abort`, and a clean `finally`. Step types (each its own file in `steps/`, each unit-tested): `wait(seconds)`, `parallel([...])`, `waitForEvent(name, filter)`, `setFlag`, `lockInput(context)`/`unlockInput`, `fade(color, seconds)`, `setArtPreset(name, seconds)`, `moveCamera(path, seconds, ease)` and `lookAt(target, seconds)`, `setFov`, `playActorClip(actorId, clip)`, `moveActor(actorId, path, speed)`, `say(lineId)`, `playSound`, `spawnProp`/`despawnProp`, `callback(fn)`. Sequences can be started by triggers, events or flag changes through a small data-driven `StartRule` list.
3. **CinematicCamera:** takes control from the player via `CameraRig` mode `cinematic`, supports Catmull-Rom paths with look-at targets, FOV changes and optional handheld shake, and always returns control with a blend. Pushes and pops the `cinematic` input context.
4. **Actors:** an `Actor` is a prop with a skeleton-ready `AnimationMixer`, a clip state machine (`idle`, `walk`, `talk`, custom clips) and a path follower. The placeholder actor is a low-poly capsule figure with procedural walk and idle motion. Real glTF characters later replace it with no code changes. No actors appear in the base build except the dev fixture.
5. **DialogueRunner** (pure logic): a node graph of `line`, `choice` (with an optional **timeout** and a **silence** option, as in Firewatch's timed responses), `setFlag`, `branchOnFlag`, `end`. Emits events for `Subtitles`, optional audio cues and actor clips. Nothing is wired to real story content.
6. **SaveGame:** flags, state, position and time of day to localStorage, versioned, with a migration hook.
7. **WorldClock:** a game-time source that can be paused, advanced or set by sequences, mapped to art presets (the base game stays fixed on golden hour unless a sequence or dev control changes it).
8. **Dev fixture:** a 20-second test sequence that locks input, fades, blends the sky from golden hour to dusk, flies the camera along a path, makes the placeholder actor walk and play a clip, shows two subtitle lines, sets a flag and returns control; plus a sample two-choice conversation with a timeout. Run both from the debug overlay. Remove them by deleting the folder.

### 5.8 Verification and dev tools

- **Screenshot harness:** `npm run shots` starts the dev server, opens it with Playwright (headless Chromium; use software GL flags such as `--use-gl=angle --use-angle=swiftshader` if the machine has no GPU), loads each camera view from `scripts/shot-views.json` at a fixed time of day and preset, waits for a ready signal (`window.__gameReady`), and saves PNGs to `screenshots/`. Compare them to `reference/` by eye every time you change the look. **A visual task is not done until you have looked at the screenshots.**
- A `?cam=x,h,z,yaw,pitch` query string freezes animation time and positions the camera for deterministic captures.
- **Tests (Vitest):** event bus, state store (save/load/migration), input context stack balance, level validator, `HeightSampler` determinism, sequencer and every step type (with a fake clock), dialogue runner (timeouts and branches), trigger enter/exit logic.
- **Debug:** `F3` overlay, `M` minimap of the playable area (debug only; the game itself stays HUD-free), `` ` `` free cam, a preset dropdown, `?biome=`, `?dev=1`. The editor is the `/editor` route.

## 6. Default controls

| Action | Default |
| --- | --- |
| Move / look | WASD / mouse |
| Sprint | Shift |
| Pause | Esc |
| Debug panel / stats overlay / minimap / free fly (all need `?debug=1`) | H / F3 / M / ` |

All actions go through the input action map, so rebinding later is data only.

## 7. Milestones (do in order; stop at each checkpoint)

**M0 · Art checkpoint (STOP for user review).** Scaffold the project and scripts, config, `StylisedMaterial`, sky, fog patch, lighting, post, `ArtDirector` with the six presets, the tuning panel, a placeholder terrain with ridgelines and a lake, a handful of procedural props (pine, oak, rock, cabin, tower) and a free-fly camera. Run `npm run shots`, review the screenshots against `reference/` and section 2, iterate until it reads as Firewatch-like, then post the screenshots and a short summary and **wait for feedback before M1**.
*Done when:* golden hour looks correct from 3 vantage points; presets blend smoothly; far forest reads as layered silhouettes; shadows are violet, not black; 60 fps on a laptop.

**M1 · Physics, movement and looking.** Rapier setup, `HeightSampler` shared by mesh and collider, the player capsule with the character controller, the camera rig, the input action map and context stack, footstep events, sprint, slopes and steps, trunk collider streaming, the pause menu, the debug overlay and physics lines.
*Done when:* you can walk, sprint, climb slopes and small steps, are blocked by trunks, rocks, buildings and the lake basin, and cannot fall through or snag on the terrain at chunk borders. Movement feel is tuned and written down in `config.ts` comments.

**M2 · Data-driven level and editor.** `level.json` v1 with validator, `PropRegistry` with `.glb` overrides, zone scatter, trails, markers and triggers, the edit mode and saving, the default level.
*Done when:* you can add, move and delete props, markers and triggers in the browser, save, reload and see the same level with colliders updated; a `.glb` dropped into `public/models/` replaces a procedural prop with no code change.

**M3 · Narrative scaffolding.** Everything in 5.7, with tests and the dev fixture.
*Done when:* `?dev=1` plays the fixture sequence and conversation end to end, input and camera are fully returned afterwards, `npm run test` is green, and no story content exists in the shipped build.

**M4 · Audio, polish, performance, deploy.** Procedural audio, settings, a performance pass, a README (run, edit, deploy, add a prop, add a sequence), Vercel deploy.
*Done when:* the build is deployed, holds 60 fps on integrated graphics at default settings, and the README is accurate.

## 8. Deferred to later builds (not part of this build)

Documented so the architecture leaves room for them. Do not build any of these now.

- **Diegetic tools:** a held paper map (generated from `level.json`), a compass, a walkie-talkie with a radio icon, and an axe, with a viewmodel for the hands. These would slot in through the input context stack, the event bus and story flags.
- **Traversal:** rope descents, ledge mantling.
- **Interaction:** contextual prompts, pick-up, carry, inspect and throw of objects, supply caches.
- **Content:** story, voiced dialogue, scripted sequences, fire and smoke simulation.

## 9. Performance budget

60 fps on a recent laptop with integrated graphics at 1080p (render scale adjustable). Targets: under 300 draw calls, under 400k visible triangles, one shadow map, instanced vegetation, texture-free materials, chunk culling, no per-frame allocations in hot paths (reuse vectors). If a feature threatens the budget, cut quality in the tuning panel first, then ask.

## 10. Defaults I chose (change if you disagree)

- Three.js and Rapier over Babylon.js (carried over from your earlier decision to use Three.js).
- Default biome is **pine-and-meadow** for the closest Firewatch match; California foothills is a one-line switch.
- Fixed **golden hour** start, with time-of-day presets built in but not animated.
- No free jump, as in Firewatch.
- No pushable props (crates and logs were removed, along with the cabin).
- Desktop keyboard and mouse only.

## 11. Rules for Claude Code

1. Read this file and `CLAUDE.md` first; follow the milestone order and stop at M0.
2. Look at your own output. For anything visual, run `npm run shots` and view the images before calling it done.
3. Make small, reviewable commits, one per sub-task, with clear messages.
4. Expose every new art or feel parameter in config and the tuning panel.
5. Keep pure logic free of Three.js so it can be tested; add tests with the code, not after.
6. Don't invent story. Dev fixtures are clearly labelled and removable.
7. Don't build anything from section 8.
8. Keep to the allowed dependency list. Ask before adding anything.
9. Keep the README current.
