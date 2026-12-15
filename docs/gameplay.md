# Gameplay systems

_For agents. Movement, wildfire, the fire engine, driving and hoses._

## Controls

| Action | Key |
| --- | --- |
| Capture mouse / look | click ("Click to begin"), then mouse |
| Walk / hurry | WASD or arrows / hold Shift |
| Use (climb the lookout tower, climb down, the fire finder, the fire engine's hose, suction intake and driver's door) | E, when its prompt shows |
| Fire finder: turn the sights, take a reading, step back | the mouse (or A / D), E, S |
| Spray (while holding the hose nozzle) | hold left mouse |
| Nozzle: straight stream / fog | R or right mouse |
| Driving: drive / reverse (S brakes first), steer, look round | W / S, A / D, mouse |
| Exit the engine (when nearly stopped) | E |
| Hide or show the minimap (free roam only; its hint sits over it) | M |
| Pause (controls, map, graphics, volume, sensitivity) | Esc |

On-screen text in play is the interact prompt (`interact.prompt: false` hides it), the controls hint while you hold the hose or drive, and the radio's subtitles ([story.md](story.md)).

### On-screen hints

The control hints all sit at the bottom centre, stacked in one column so they never overlap (`src/ui/hintDock.ts`, `config.ui.dock`). From the top: the radio's keys while answers show (“↑ ↓ Choose · Space Send reply”), the controls of what is in hand (the hose with its water tank above, the engine while driving, the fire finder), and the walk keys for a moment as the player is let go ([story.md](story.md)). Each has its own slot, which opens and closes as its hint comes and goes, so the others slide rather than jump. The column's top is kept in the CSS variable `--dock-top`: the interact prompt keeps `clear` px above it (at 14% up, or 9% under the subtitles, unless the stack is taller), and the subtitles keep above both (`--prompt-low` is the room the prompt takes under them).

**Main and pause menus** (`src/ui/Menu.ts`, `config.menu`), one layout: a column on the left (the game's name, then what to do; an item hovered or open sits on the accent tag the radio's answers use, its shape always there so it does not flicker as its color fades) and a panel beside it for Chapters or Settings. Either pauses the game (the `menu` input context). **The main menu** opens on load: the world behind it, held still, from the lake's old dock looking across the water to the lookout on its hill (`menu.view`, the free camera), no scene playing. Continue (Begin, before anything has been played; below it, the scene it plays) plays the scene the campaign is at; Chapters lists every scene, numbered, with what is done and what is playing, and after them, set apart, the extras ([story.md](story.md#extras)) (`config.story.unlockAll`; [story.md](story.md#which-scene-plays)); Free roam; Settings. A pick fades into play from the view behind, which holds still meanwhile (the free camera's controls are off while the menu's view shows, so the mouse does not turn it). Free roam from here starts on the dock where the view stands, with the engine nearby on the lakebed (`menu.freeRoamEngine`). **The pause menu** (Esc, or losing the pointer) blurs the view behind it and names the scene under “Paused”: Resume, Chapters, Free roam, Settings, and Main menu (the scene stops, the world goes back as the game opens). Whatever plays is a click, which captures the mouse. Esc closes an open panel; so does a click on the bare view. Settings: Graphics (Low / Medium / High, from `config.graphicsQuality`; see [performance.md](performance.md#graphics-levels). Low is the default (`config.graphicsDefault`). It applies at once and moves the debug panel's Render scale slider; once a value there moves off the level, the menu shows "Custom (n%)"), mouse sensitivity, volume (with audio on), and the controls (`CONTROLS`, in key caps: walk, hurry, pause; the rest show on screen when they apply). Settings persist in `localStorage`; invert Y and head-bob are not in the menu (`config.look.invertY`, `config.feel.headBob`). There is no jumping (Space is the radio's continue key).

## Movement and physics

- **`src/physics/PhysicsWorld.ts`** sets up Rapier:
  - a heightfield built from `HeightSampler`, with the same 2 m grid and triangles as the near terrain mesh. Rapier splits each cell along the other diagonal from the mesh, so `buildHeightfield` lays the grid out a quarter turn round and the collider is turned back. Otherwise the collider sits up to several centimeters above the drawn ground in hollows, and the walk climbs it.
  - boundary walls
  - invisible blockers over lake water deeper than `physics.lakeWadeDepth` (one box per run of deep cells, so the lake can be any shape)
  - static prop colliders (rocks, buildings, and the whole lookout tower: see [Lookout tower](maps.md#lookout-tower))
- **Streamed colliders:** trees and scattered rocks get colliders only within `physics.streamRadius` of the player.
- **The loop:** simulation runs at a fixed 60 Hz, and the camera is interpolated between steps.
- **`src/player/PlayerController.ts`** is a kinematic capsule driven by Rapier's character controller (autostep, snap-to-ground, slope limits).
  - **Pace:** a walk is a steady hiking pace (`player.walkSpeed`, 2.4 m/s), and Shift hurries to a jog (`sprintSpeed`, 4.8 m/s). The player takes under half a second to get going and to stop (`accelTime`, `decelTime`), and the hurry ramps in over a few strides (`sprintRampTime`).
  - **Catches:** now and then Rapier's controller all but stops a step that presses down onto the ground, with nothing in the way: a catch on the heightfield's edges. A step that gives less than `player.catchShare` of the move, while touching only the ground (every contact normal at least `catchGroundNormal` up), is taken again without the press. Without this, the step's velocity drops to nothing and the walk stalls for a moment.
  - Its speed responds to direction (strafing and walking backwards are slower) and to the slope underfoot. Uphill speed falls off exponentially with grade (`player.uphillSlowdown`, floored at `minSlopeFactor`), so steep climbs are slower but never a crawl.
  - Sprint ramp-up and acceleration are quicker uphill (`player.uphillRampBoost`).
  - **Ground following ("friction"):** when grounded, each step moves along the terrain (the vertical part is the ground's own rise or fall) rather than falling under gravity. Standing still on a slope holds position, and walking across a slope does not drift downhill. All of this is the terrain's: with the feet more than `player.structureClearance` above it (on a deck, the lookout's catwalk or cab) the floor counts as level, so the hill under a structure neither slows the player nor lifts them (`onTerrain` in `src/player/movement.ts`). There the step is not pressed down into the floor either (`groundStick` is the terrain's only): pressing into a flat floor makes Rapier's controller catch now and then, a stutter in the walk; snap-to-ground keeps the player on it.
  - It emits `footstep` events on the stride and a `player:landed` event.
  - The maths is in `src/player/movement.ts`, which is pure and tested.
- **`src/player/CameraRig.ts`** has player, free and cinematic modes, with blended switches. The player mode adds:
  - head-bob locked to the footsteps (`headBob` in `src/player/movement.ts`, pure and tested; `config.feel`). Each step covers `strideWalk` (1 m, about 2.4 steps a second) up to `strideSprint` (1.55 m, about 3.1 a second). The head is lowest as each foot lands, with a slight nod down (`bobPitchDeg`), and sways toward the foot it stands on. The vertical motion is a vaulting arc, crisp at a walk (`bobWalkCusp`) and rounder hurrying (`bobSprintCusp`). Hurrying does not make the bob bigger, because the faster steps already make it livelier: the vertical stays near the walk's (`bobSprintVertical`) and the sway narrows (`bobSprintLateral`). Below a walk the bob fades out with speed.
  - breathing
  - strafe and step roll
  - a sprint FOV kick
  - a spring landing dip
- **Audio:** `src/audio/Footsteps.ts` synthesises footsteps per surface (grass, dirt, rock, wood, water) with Web Audio. There are no sample files. Sound is off for now; set `config.audio.enabled` to `true` to turn it back on.
- **Tuning:** every feel number is in `config.player`, `config.look`, `config.feel` and `config.physics`.

## Wildfire

`src/fire/`. Fires are **authored, not simulated**: each stage of the game says what burns, where, how hard, and when it changes. Nothing spreads on its own. Settings are in `config.fire`.

- **Data** (`fireTypes.ts`, pure): a *fire scene* has areas, smoke columns, wind and haze. An **area** is a circle or polygon in world metres with a **state**:
  - `burning`: flames, with char under them;
  - `smouldering`: burned out, with embers and thin smoke;
  - `burned`: a cold black scar;
  - `scorched`: singed only (browned leaves, dark ground).

  Options: `intensity` (flame height and density, glow, smoke), `coverage` (patchy fire below 1), `edge` (ragged outline width), `fringe` (scorch ring outside), `flameScale` (flame height multiplier, so a burning building's flames climb over its roof), `smoke` (column scale, 0 = none), `extinguishable` and `resistance` (see below), and `spreadFrom` (the next state change sweeps out from this point instead of fading in everywhere). A **smoke column** on its own (`columns`) stands anywhere, for fires beyond the maps.
- **Scenes:** `src/data/fire-scenes.json` holds the presets, in story order around the fire camp: `smoke-report` (a column rising behind the big hill to the northwest, at about bearing 325° from the lookout; its wind is light so the column stands up on its bearing; First Smoke's fire), `cabin-fire` (the landing cabin alight; the player can put it out), `training-burn` (the burn prop in the fire station's yard, small and quick to put out; no scene uses it now), `hill-fire` (the knoll by the landing ablaze and extinguishable, a big wildfire on the hill behind it, smouldering and burned ground further back), `camp-blaze` (all of `hill-fire`, the hill's fire a little bigger, with the landing cabin alight too: the extra Fire on the Hill) and `aftermath` (all of it burned, a few hot spots). Load one with `?fire=<id>`, `npm run shots -- --fire <id>` or the debug panel. They are validated on load and by the tests.
- **API** (`FireDirector.ts`, pure, tested; `game.fire`), for stages, sequences and tools:

  ```ts
  fire.loadScene(scene, { transition: 8 });            // replace everything (clear() for none)
  fire.setArea({ id, shape, state: 'burning', intensity: 0.9, spreadFrom: [x, z] }, { transition: 30 });
  fire.setState('east-flank', 'smouldering', { transition: 60 });
  fire.addSpotFire(x, z, { radius: 2 });              // a small fire the player can put out
  fire.setColumn({ id: 'far-smoke', position: [x, z], height: 600 });
  fire.setWind(directionDeg, speed); fire.setHaze(0.4);
  fire.extinguish(x, z, radius, amount);              // a tool calls this each step with amount × dt
  fire.putOut(id);                                     // a whole extinguishable area at once
  fire.nearestSuppressible(x, z, maxDistance);        // the spot fire a tool or prompt should target
  fire.canSuppress(x, z); fire.nearestFire(x, z, r); fire.heatAt(x, z); fire.burnAt(x, z);
  ```

  Events on the game bus: `fire:scene`, `fire:area`, `fire:spot`, `fire:suppressed` (`affected`, `blocked`, `cellsOut`), `fire:out` (an area was put out completely).
- **Putting fires out:** only areas with `extinguishable: true` respond (spot fires by default). Each call lowers heat in every cell the radius reaches (any part of the cell), less toward the edge and divided by the area's `resistance`. Cells that drop below `outHeat` go out and steam for `steamSeconds`. Cells about to ignite are wetted too, so a wet line holds. When all of an area is out, it becomes `burned` and `fire:out` is sent. Big fires (not extinguishable) report `blocked` cells, so a tool can tell the player it is hopeless. Relighting an area (`setState(id, 'burning')`) clears its suppression.
- **Grids** (`FireField.ts`, pure, tested): areas are rasterised into heat, char, suppression and steam per cell.
  - The **fine grid** (`fire.cell`, 2 m) covers the barrier (the walkable world) plus `fire.margin`. Flames, wisps, embers, steam and suppression are here.
  - The **coarse grid** (`fire.farCell`, 12 m) covers every area's square plus `fire.farReach`. Beyond the barrier, fires show from it.
  - State changes ease over the transition, with per-cell jitter or the `spreadFrom` sweep.
- **Drawing** (`FireRenderer.ts`, three draws plus texture uploads only when the grids change):
  - **Burn maps:** the grids as textures that every stylised material reads (`burn` option in `src/art/StylisedMaterial.ts`).
    - Ground, buildings and rocks char per pixel, with ash drifts and flecks, a scorch ring and glowing ember flecks where hot.
    - Bark chars.
    - Leaves brown, then drop. `look.leafKeep` of burned trees keep brown leaves; the rest stand as bare snags, shadows included.
    - Grass and small plants burn away.
    - Far tree cards darken and thin.
    - **Fire light** (the heat, blurred to `look.lightReach`) lights everything near flames.
  - **Flames** (`Flames.ts`): procedural flickering cards that lean downwind. Every hot cell has a chance of one (at least `minNear` near the camera, so spot fires always show), every 2nd or 4th cell further out (larger), and coarse-grid cells far away. Forest cells crown (`crownHeight`). Capped at `flames.max`, nearest first.
  - **Smoke** (`Smoke.ts`): soft lit puffs that loop in the shader. Columns rise per area (several over a large fire), lean with the wind, shear out at the top and glow from below near the flames. Low wisps rise over the flames near the camera, and steam where fire was put out. Puff counts keep a column continuous (`smoke.overlap`).
  - **Embers** (`Embers.ts`): sparks from flames within `embers.range`.
  - **Haze:** the scene's haze, plus more near big fires (`haze.*`), tints the sky toward the smoke colour, thickens the fog and dims the sun's glow.
- **Cost:** with no fire, the shaders skip all fire work (`uFireOn`) and nothing is picked or uploaded. With fire, there are three extra draws. Sites are re-picked twice a second or after moving `refreshDistance`.

## Fire finder

The lookout's instrument for taking a smoke's bearing (`src/lookout/FireFinder.ts`; the maths in `bearings.ts`, pure and tested; tuning in `config.fireFinder`). Bearings are degrees clockwise from north (-Z), as on the dial.

- **Using it:** E at the finder (`tower_firefinder`, `use:firefinder`) pushes the `instrument` input context (look, A / D, S, E, pause and the radio's keys; no Shift) and blends the camera (`blend` s) to the rear peep sight: the eye just behind it (`back`, `rise`), a narrow view (`fov`), looking along the arm through the front sight's hair. A key pressed before the context changed never acts in the new one (`Input.pressed` keeps each press with the `ContextStack.generation` it was made under), so an S tapped while walking about does not step back from the finder the moment it opens.
- **Turning:** the mouse swings the arm (`turn` of the look), and is the control the hint shows. A / D also turn it, `keyTurn` °/s. The view's pitch is held within `pitchUp` and `pitchDown`. The arm in the world turns with it; the dial stays put.
- **Reading:** the bearing and its compass point (one of eight, `compassPoint`: "325° NW", no label) show at the top of the screen (`src/ui/FinderReadout.ts`). E takes a reading: the event `finder:reading` (`{ bearing, x, z }`: the whole degree and where the finder is) and a "Reading 325° NW" badge for `readingShow` s. Scenes go on it (a `sight` goal, [story.md](story.md#goals)).
- **Leaving:** S steps back: the player stands where they were, facing the way the sights point.
- The controls hint (as for the hose) shows the keys while it is open; the interact prompt hides.

## Vehicles

The fire engine (`src/vehicles/`, model in `src/world/props/fireEngine.ts`) is a wildland engine in the world's low-poly, flat-coloured style: a crew cab behind a long hood with a brush guard and a light bar, a compartment body with roll-up doors, the pump panel at the back, a booster hose reel, a ladder and two hard suction hoses on top. It is an original design with no markings. Every size and colour is in `config.vehicles.fireEngine`.

- **Placing it.** There is one engine, and it is not on the map until you put it there. In the debug panel's **Engine** section (`?debug=1`, then H), pick a spot from the dropdown or press **Place here** (or G) to drop it where you look, facing away from you. Placing it again moves it, and "No engine" takes it away. `?engine=<spot>` parks it at start (screenshot views use this). In code: `game.vehicles.placeAtSpot(id)`, `placeAt(x, z, yaw)`, `remove()`.
- **Spots** are markers of kind `vehicleSpot`, made in `scripts/build-world.ts`: `engine_station` (town, in its bay in the fire station's hall, nose to the doors), `engine_landing` (fire camp turnaround), `engine_staging` (up the fire road short of the landing, nose to the fire: where Fire on the Hill starts) and `engine_lake` (down on the lake's dried bed below the old west shore, beside the dock, at the water's edge, its back to the water for drafting; the lake has dropped, so the engines drive down to it). A spot faces the way its rotation points, and trees and dressing keep `vehicles.spotClearance` away from it.
- **In the world** (`Vehicles.ts`): each vehicle is its own mesh (body plus four wheels) and a kinematic Rapier body (three boxes), not part of the merged static props, so it can move at any time. `setPose(x, z, yaw)` sets it on the ground and roads under its wheels (pitch and roll from `groundPose.ts`) and turns the wheels by the distance moved. `setSteer(angle)` turns the front wheels.
- **State** (pure and tested):
  - `VehicleState.ts`: the driver (`enter`/`exit`, used by driving); hose lines on the discharges and the reel (`connectLine`); the water supply (`connectHydrant` on any intake, `startDraft` on the suction intake); the tank (`pump`, refilled by a hydrant or a draft); `canMove` (false while anything is coupled); and `snapshot`/`restore` for saves. Each action returns `{ ok }` or a reason (`not-allowed`, `port-busy`, `wrong-port`...). The engine allows everything while it is on the map (`setCapabilities` is there for later play to limit it). Each change emits a `vehicle:*` event.
  - Ports and named points (`fireEngineLayout.ts`): `discharge-left`/`-right` and `intake-rear` (suction) on the pump panel, `intake-side` (hydrant), `reel`, `driverDoor`, `driverEye`. Use `vehicle.anchor(name)` for world positions and `anchorDirection` for which way a coupling faces.
  - Water (`waterSources.ts`, `Vehicles.waterSource`): the nearest town hydrant within `vehicles.water.hydrantReach`. For a suction intake it also finds the nearest water deep enough to draft from within the suction hose's length and lift: the lake (`draftSite`) or a portable tank (`dropTank` props: `tanksOf`, `tankDraftSite`, the nearest point of its water inside its walls), whichever is nearer. Each site says which water it is and where its surface stands, so the hard suction goes down into the right water.
- The debug overlay (F3) shows where the engine is, its tank, its water supply, the pump, priming and charged lines, and the hose (pattern, pressure, where the water lands).

## Driving

E at the driver's door (it glows; the prompt reads **Drive**, or **Stow everything and drive** when the hose is out, the water is on or the suction is in the lake) gets in. Anything coupled is stowed first: a real engine does not drive off with lines out. The camera goes to third person behind the truck.

- **Controls.** W drives, S brakes and then backs up, A / D steer. The mouse moves the camera round the truck; after `camera.recenterDelay` s without the mouse while moving it swings back behind. E (**Exit**) gets out once it is below `exitSpeed`, beside the driver's door, facing the way the truck points; the parking brake goes on, so a parked truck does not move. The controls show at the bottom centre while driving, each key in its own square.
- **Handling** (`src/vehicles/driving.ts`, pure, tests in `tests/driving.test.ts`): a bicycle model. Throttle eases off toward `maxSpeed` (16 m/s, about 58 km/h); pressing against the way it rolls brakes first, then reverses up to `maxReverse`; with no pedal it coasts down. The front wheels turn at `steerRate`, less at speed (`steerAtSpeed`), and it turns about the rear axle on its real wheelbase. The body sits on the ground and roads under its wheels each step (`groundPose.ts`), drawn between steps (`Vehicle.interpolate`), with the wheels turning and steering.
- **Hills.** It drives onto ground up to `maxSlope` (about 36°; most of the maps' hills are under that). Climbing, its top speed falls toward `hillSpeed` of top speed at the steepest grade, so it crawls up in low gear; off the pedals it feels `roll` of gravity along the slope, so it runs on downhill and rolls back on a steep climb, but stays put on gentle ground.
- **What stops it** (`DriveSystem.ts`): before each move the truck's box (lifted `clearance` m, so kerbs do not count) is tested against what the player bumps into: trees, rocks, buildings, props and the lake's deep water (`PhysicsWorld.overlapsBox`). It also stops at the bounds' edge (the barrier) and on ground steeper than `maxSlope`. The debug overlay (F3) shows the speed and what stopped it. Blocked, it stops, or bounces back a little at speed (`bounce`). Parked against something, it can still drive out.
- While you drive, the player's capsule rides along without colliding, so collider streaming, the fire and the minimap follow the truck. Taking the engine away or moving it from the debug panel puts you back on foot.
- Every number is in `config.vehicles.driving` (with `camera` for the third-person view).

## Hoses and drafting

The hose (`src/hose/`) follows how a wildland engine crew works a booster line, simplified so each step is one press of E at a part of the truck. The part you are aimed at glows faintly the moment you aim at it, breathing slowly (`hose.highlight`; `fade` > 0 fades it in and out) and the prompt says in plain words what E will do. Every number is in `config.hose` and `config.vehicles.fireEngine` (`tankCapacity`, `refillRate`, `primeTime`).

Both are at the back of the truck:

| Part | E does |
| --- | --- |
| **The hose** (hangs down the back on the right, its nozzle on the tailboard) | **Deploy hose** (the water to it comes on) / **Stow hose** (and it is shut off) |
| **Suction intake** (low middle; only shows near water deep enough to draft from) | **Fill tank from lake** / **Stop filling from lake** (at a portable tank: **Fill tank from the drafting tank**) |

- **Deploying the hose.** You get the nozzle; the 1" booster line (`hose.length`, 61 m) comes off the reel on the roof, over the back and tailboard, and lies where you walk, following the drawn ground and roads (`hose.lay`). Walk back over it and the slack is taken up; at full length it pulls taut, then stops you.
- **Spraying.** At the bottom centre, under the interact prompt: while you hold the hose, its controls (Spray on the left mouse button, R to switch the pattern; in the hint dock, see [Controls](#on-screen-hints)). The hose runs back from the nozzle under your arm (`hose.hand.carry`, `carryBack`), out of sight ahead. Above them, the water tank (a drop, then litres) while the hose is out, or while filling from the lake; or, when you try to spray with no water coming, why, in yellow ("The water tank is empty"), for `hose.hintLinger` seconds. `hose.hint: false` hides it all. Hold left mouse to spray; R or right mouse switches a **straight stream** (narrow; about 21 m at its best angle) and **wide fog** (about 7 m). These match a real 1" booster line with a combination nozzle. Pressure builds over `hose.chargeTime` after the hose is taken out. The stream is a ballistic arc with drag (`stream.ts`). The nozzle points where you look, lifted `hose.aim.lift` (about 7°, as a nozzle is held a little high to carry the water), one-to-one with the view so the aim is easy to fine-tune (`nozzleElevation`): looking level it lands about 13 m out, 11° down about 7 m, 11° up about 17 m. It stays between `aim.minElevation` and `aim.maxElevation` (about 34°, so looking at the sky does not send the water straight up). The nozzle in hand turns to where the water will go, all the time you hold it, and follows the view over `aim.smooth` s. Each step's water is a parcel that flies its own path, so sweeping the nozzle bends the stream after it; its droplets leave with it and show where the core breaks up. Trees, rocks, buildings and the truck stop it (`PhysicsWorld.castSolid`), except a collider box marked `passWater` (the log cabins' open doorway: the water goes in where the player cannot), and it lands on the lake's surface; where it lands, `fire.extinguish` knocks the fire down over `nozzle.*.radius` at `rate`. Flow comes out of the 1900 L tank.
- **Filling from the lake (drafting).** Park with the back of the truck to deep water (the `engine_lake` spot), or to a portable tank (`dropTank`; none stands in the world for now). One press at the suction intake lays the 6 m hard suction to a strainer in the water and primes the pump; after `primeTime` the pump draws from the lake and refills the tank at `refillRate`, also while you spray. It works only where the water is within `vehicles.water.suctionLength`, no more than `maxLift` (3 m) below the pump and at least `minDepth` deep. A hydrant in town (within `hydrantReach`) feeds the tank without priming.

- **The water** (`hose.water`), drawn after the smoke and fogged like it, so it reads through a smoke column. A faceted, low-poly **core** (`StreamCore.ts`), drawn through the parcels in flight, holds together as a rope of water, thickening, then breaks up (`core.breakup` of the flight) into **droplets** (`WaterSpray.ts`, small lit spheres) and soft **mist** that drifts, rises a little and lies on the ground. Fog is a short, wide, faint cone of mist and droplets. Where the water lands, a splash of mist goes up. All of it is lit like the smoke: lit and shade colours, a sun glint, and a warm scatter when you look toward the sun. Droplets and mist near the camera fade out (`nearFade`, `mistNearFade`), so the spray never fills the screen.

Moving or removing the engine uncouples everything and the hose goes back on the reel. Pieces: `hoseLay.ts` (the laid path, slack, leash; pure), `smoothPath.ts` (smoothing the laid path; pure), `stream.ts` (trajectory and pressure ramp; pure), `HoseSystem.ts` (interactions, flow, drawing), `src/vehicles/PartHighlight.ts` (the glow on the part aimed at, also the driver's door), `src/ui/HoseHint.ts` (the on-screen controls hint, also for driving), `TubeMesh.ts`, `StreamCore.ts` (the faceted core), `WaterSpray.ts` (droplets and mist as points, and the shared water shading), `nozzleModel.ts`. Tests in `tests/hose.test.ts`.
