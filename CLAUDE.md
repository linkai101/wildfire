# Base 3D game (Firewatch-style first-person foundation)

The full plan is in **`PLAN.md`**. Read it completely before doing anything, and follow its milestone order. **Stop at M0 (art checkpoint) and wait for the user's feedback before starting M1.**

Summary: a Three.js + TypeScript + Vite first-person game with Rapier physics, a data-driven editable level (`src/data/level.json`), diegetic tools (paper map, compass, walkie-talkie), rope descents, physical props, and content-free narrative scaffolding (events, triggers, state, sequencer, cinematic camera, actors, dialogue runner) for later story work. The look targets Firewatch: painterly, near-textureless, golden hour, coloured fog, layered ridgelines, violet shadows. No HUD.

## Commands
- `npm run dev`, `npm run build`, `npm run typecheck`, `npm run test`, `npm run shots`
- If the project is not scaffolded yet, scaffold it first so all five scripts work.

## Hard rules
- Dependencies allowed: `three`, `@types/three`, `@dimforge/rapier3d-compat`, `postprocessing`, `lil-gui`; dev: `vite`, `typescript`, `vitest`, `playwright`. Ask before adding anything else.
- All assets are original, procedural or CC0. Never copy or trace Firewatch assets, Olly Moss's artwork, logos, names or character designs.
- Pure logic (sequencer, state, event bus, dialogue graph, validators) imports nothing from Three.js, and has tests.
- Every art or feel tunable lives in `src/config.ts` or `src/art/` and appears in the tuning panel (`H`). No magic numbers in systems.
- Do not write story content. Dev fixtures live in `src/data/dev-fixtures/` and load only with `?dev=1`.
- Visual work is not done until you have run `npm run shots` and looked at the screenshots next to `reference/`.
- Small, reviewable commits. Keep `README.md` current.
