/**
 * Scenes and missions: what a scene is given to work with. A scene's logic
 * talks to the game only through a SceneContext, so it runs (and is tested)
 * without Three.js; src/story/SceneDirector.ts builds the real one.
 */
import type { PathTrack, Vec2 } from './pathProgress';
import type { FlagValue } from './campaign';
import type { SceneHint } from './hints';
import type { RadioQueue } from './radio';
import type { PageReader } from './pages';
import type { SceneFile, SceneKind, WorldState } from './sceneFile';

export type Vec3 = [number, number, number];

export interface ScenePlayer {
  x: number;
  z: number;
  /** The feet's height (world y, not above the ground). */
  y: number;
  /** Ground speed (m/s). */
  speed: number;
  /** The eye (the camera, wherever it is: on a fire finder's sights too) and the way it looks (unit). */
  eye: Vec3;
  forward: Vec3;
  /** The trigger whose instrument the player is at (the fire finder), or null. */
  using: string | null;
  /** At the wheel of the fire engine. */
  driving: boolean;
}

/** What happened in the world that a scene may wait for. */
export type SceneEvent =
  /** An interaction was used (once its fade is over, for one that moves the player). */
  | { kind: 'use'; trigger: string }
  /** A fire finder reading: the bearing (degrees from north) the sights were on, from the finder at (x, z). */
  | { kind: 'reading'; bearing: number; x: number; z: number };

/** A world change: a scene's settings, the preset blending in over `blend` s. */
export type WorldChange = WorldState;

export interface SceneMarker {
  x: number;
  /** Height above the ground (or the water) there. */
  y: number;
  z: number;
  /** The marker's rotation (radians). */
  yaw: number;
}

export interface SceneContext {
  /** Seconds since the scene began (simulation time: stops while paused). */
  readonly time: number;
  player(): ScenePlayer;
  /** The ground (or the water's surface) at (x, z). */
  height(x: number, z: number): number;
  /** A level path (road or trail) as drawn: its spline resampled every metre. Null if there is none. */
  path(id: string): PathTrack | null;
  marker(id: string): SceneMarker | null;
  /** An interactable trigger's centre (y: height above the ground there). Null if there is none. */
  trigger(id: string): SceneMarker | null;
  readonly radio: RadioQueue;
  /** Pages on a field of colour, the world out of sight (src/story/pages.ts). */
  readonly pages: PageReader;
  /** Where the fire engine stands (ground x, z), or null if it is not on the map. */
  engine(): { x: number; z: number } | null;
  /** A fire area of the fire now (its centre, and whether it still burns), or null if there is none by that id. */
  fire(id: string): { x: number; z: number; burning: boolean } | null;
  /** Hold the player inside this polygon (walls and all); null: the world's barrier again. */
  setBounds(polygon: Vec2[] | null): void;
  /** Lead the player: the way to walk (unit x, z) and the pace (m/s). Null: the player walks. */
  walk(guide: { x: number; z: number; speed: number } | null): void;
  /** Aim the view at a point (the mouse can look a little way off it). Null: free look. */
  look(at: [number, number, number] | null): void;
  /** Put the player at (x, z) on the ground (or `up` m above it: a deck), at once, facing `toward` (x, z) if given. */
  place(x: number, z: number, toward?: Vec2, up?: number): void;
  /** Change the world: the time of day (blending over `blend` s), the fire, the engine, locked interactions. What is left out stays. */
  setWorld(change: WorldChange): void;
  /** Fade out, call `atDark` while the screen is dark, fade back in. False if a fade is running. */
  cut(atDark: () => void): boolean;
  readonly cutting: boolean;
  /** Show the player where to go or look (a beacon, motes along the way, a pointer at the screen's edge). Null: none. */
  hint(h: SceneHint | null): void;
  /** Read a campaign flag, or set it (saved). */
  flag(name: string, value?: FlagValue): FlagValue | undefined;
  /** The scene is over: it is marked done and play goes on as free roam. */
  complete(): void;
}

export interface SceneRun {
  /** One fixed simulation step (dt in seconds). */
  update(dt: number): void;
  /** Something happened in the world (an interaction used, a reading taken). */
  onEvent?(e: SceneEvent): void;
}

/** Where to play a scene from (the editor's "play from here"): a waypoint (its index). */
export interface SceneStart {
  waypoint?: number;
  /** Go on from where the player stands (one scene running on from the last), not put at the waypoint. */
  here?: boolean;
}

export interface SceneDef {
  id: string;
  /** Shown on the title card and in the menu. */
  title: string;
  kind: SceneKind;
  /** The scene file it plays (src/data/scenes/), if it is one. */
  file?: SceneFile;
  create(ctx: SceneContext, start?: SceneStart): SceneRun;
}
