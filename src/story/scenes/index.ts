/**
 * Every scene, in campaign order. Scenes are files (src/data/scenes/<id>.json,
 * src/story/sceneFile.ts), made in the scene editor (?edit) or by hand; every
 * file there is picked up. Scenes are built out of order: put a scene's id in
 * ORDER where it falls in the story, whether the ones around it exist yet or
 * not (a file not in ORDER comes after the rest). Extras (kind `extra`, outside
 * the story) come after the story's scenes, and are not part of its order.
 */
import type { SceneDef } from '../scene';
import { storyOrder } from '../campaign';
import { validateScene, type SceneFile } from '../sceneFile';
import { sceneFromFile } from '../sceneScript';

/** Campaign order, by id (extras come after, by id). */
const ORDER = ['prologue', 'orientation', 'trail', 'first-smoke'];

const files = import.meta.glob<SceneFile>('../../data/scenes/*.json', { eager: true, import: 'default' });

/** The scene files, in campaign order. */
export const sceneFiles: SceneFile[] = Object.values(files).sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));

function rank(f: SceneFile): number {
  const i = ORDER.indexOf(f.id);
  if (f.kind === 'extra') return ORDER.length + 1;
  return i < 0 ? ORDER.length : i;
}

const ids = new Set(sceneFiles.map((f) => f.id));
for (const f of sceneFiles) {
  const errs = validateScene(f, { scenes: ids });
  if (errs.length) throw new Error(`Scene "${f.id}" (src/data/scenes/${f.id}.json):\n  ${errs.join('\n  ')}`);
}

export const scenes: SceneDef[] = sceneFiles.map(sceneFromFile);

/** The story's scenes in order: what progress counts (no extras). */
export const sceneOrder = storyOrder(scenes);

/** The extras (outside the story), in menu order. */
export const extraScenes = scenes.filter((s) => s.kind === 'extra').map((s) => s.id);

/** Every scene id: the story's, then the extras. */
export const sceneIds = scenes.map((s) => s.id);

export function sceneById(id: string): SceneDef | undefined {
  return scenes.find((s) => s.id === id);
}
