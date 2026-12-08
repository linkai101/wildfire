# Roadmap: what is not built yet

_For agents. What is planned but missing, and how it should fit the existing code. This replaces the original `PLAN.md` (in git history), whose built milestones are now described in the other docs._

Built so far: the art pipeline and presets, three maps with a shared distant landscape, walking and physics, the lookout tower with interactions, authored wildfire, the drivable fire engine with hoses and drafting, and the world editor. Not built: everything below.

## Narrative scaffolding (next)

Content-free, tested infrastructure for story work. Pure logic (sequencer, state, dialogue graph) imports nothing from Three.js. Dev fixtures go in `src/data/dev-fixtures/` and load only with `?dev=1`. **Do not write story content.**

What exists to build on: `EventBus` (typed events, `src/core/EventBus.ts`), the input context stack with a `cinematic` context (`src/core/InputContexts.ts`), `CameraRig`'s `cinematic` mode (a pose, not yet driven), `Fader`, interactable triggers that emit `interact` (`src/core/interactions.ts`), `ArtDirector.apply(name, seconds)`, and the `FireDirector` and `Vehicles` APIs.

1. **GameState / SaveGame**: a serialisable store of flags, counters and the player's position with `get/set/subscribe`; versioned JSON save/load to localStorage with a migration hook. Include `VehicleState.snapshot/restore` and the fire scene.
2. **Trigger volumes**: Rapier sensors from the level's `triggers`, emitting `trigger:enter/exit` with the trigger's tags; one-shot and repeatable. (Today triggers are only used for E interactions.)
3. **Sequencer** (pure): runs a `Sequence` (steps in TypeScript or JSON) with `start`, `skip`, `abort` and a clean `finally`. Step types, each in its own file and unit-tested with a fake clock: `wait`, `parallel`, `waitForEvent`, `setFlag`, `lockInput`/`unlockInput`, `fade`, `setArtPreset`, `moveCamera`, `lookAt`, `setFov`, `playActorClip`, `moveActor`, `say`, `playSound`, `spawnProp`/`despawnProp`, `callback`, plus fire steps (`fireScene`, `setFireArea`). Sequences start from triggers, events or flag changes through a small data-driven `StartRule` list.
4. **CinematicCamera**: drives `CameraRig`'s `cinematic` mode along Catmull-Rom paths with look-at targets, FOV changes and optional handheld shake; always hands control back with a blend; pushes and pops the `cinematic` input context (always balanced).
5. **Actors**: a prop with an `AnimationMixer`, a clip state machine (`idle`, `walk`, `talk`, custom) and a path follower. The placeholder is a low-poly capsule figure with procedural walk and idle; glTF characters later replace it with no code changes.
6. **DialogueRunner** (pure): a node graph of `line`, `choice` (optional timeout and a silence option), `setFlag`, `branchOnFlag`, `end`. Emits events for subtitles, audio cues and actor clips.
7. **Subtitles** UI: one line at the bottom, for dialogue.
8. **WorldClock**: game time that sequences can pause, advance or set, mapped to art presets.
9. **Dev fixture** (`?dev=1`): a ~20 s sequence that locks input, fades, blends golden hour to dusk, flies the camera, walks the placeholder actor, shows two subtitle lines, sets a flag and returns control; plus a two-choice conversation with a timeout.

Done when `?dev=1` plays the fixture end to end, input and camera are fully returned afterwards, `npm run test` is green, and no story content ships.

## Editor: sequences mode

A second tab next to World in `/editor`, on the same `History` / document pattern:
- a sequence is a JSON document in `src/data/sequences/<id>.json`;
- a timeline panel with one track per step family (camera, actors, subtitles and dialogue, art preset, fades, flags, fire);
- camera keys captured from the editor's fly camera, drawn as frusta along the path;
- actor paths dragged on the ground with the existing gizmo;
- play/scrub through the real `Sequencer` and `CinematicCamera`;
- sequences refer to markers (`cameraPoint`, `actorSpawn`) and trigger tags by id.

## Audio

`AudioBus` and procedural footsteps exist but are off (`config.audio.enabled = false`). Still to do: wind that varies with height and gusts, a bird/insect layer that follows the clock and preset, fire and engine sounds, and `public/audio/<name>.ogg` overrides for placeholders.

## Polish and performance

- An integrated-GPU performance pass (see [performance.md](performance.md)).
- Real models for the placeholder `structure` buildings (fire station, ranger station and others).
- Input rebinding UI (actions are already data).

## Later (not scheduled)

- Diegetic tools: a held paper map generated from the level, a compass, a walkie-talkie, an axe, with a hands viewmodel.
- Traversal: rope descents, ledge mantling.
- Interaction: pick-up, carry, inspect and throw; supply caches.
- The story itself.
