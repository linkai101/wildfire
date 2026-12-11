/**
 * Scenes and missions: what a scene is given to work with. A scene's logic
 * talks to the game only through a SceneContext, so it runs (and is tested)
 * without Three.js; src/story/SceneDirector.ts builds the real one.
 */
import type { PathTrack, Vec2 } from './pathProgress';
import type { FlagValue } from './campaign';
import type { SceneHint } from './hints';
import type { RadioQueue } from './radio';
import type { SceneFile } from './sceneFile';

export interface ScenePlayer {
  x: number;
  z: number;
  /** Ground speed (m/s). */
  speed: number;
}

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
  readonly radio: RadioQueue;
  /** Hold the player inside this polygon (walls and all); null: the world's barrier again. */
  setBounds(polygon: Vec2[] | null): void;
  /** Lead the player: the way to walk (unit x, z) and the pace (m/s). Null: the player walks. */
  walk(guide: { x: number; z: number; speed: number } | null): void;
  /** Aim the view at a point (the mouse can look a little way off it). Null: free look. */
  look(at: [number, number, number] | null): void;
  /** Put the player at (x, z) on the ground, at once, facing `toward` (x, z) if given. */
  place(x: number, z: number, toward?: Vec2): void;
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
}

/** Where to play a scene from (the editor's "play from here"): a waypoint (its index). */
export interface SceneStart {
  waypoint?: number;
}

export interface SceneDef {
  id: string;
  /** Shown on the title card and in the menu. */
  title: string;
  kind: 'mission' | 'scene';
  /** The scene file it plays (src/data/scenes/), if it is one. */
  file?: SceneFile;
  create(ctx: SceneContext, start?: SceneStart): SceneRun;
}
