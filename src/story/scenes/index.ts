/**
 * Every scene, in campaign order. Scenes are files (src/data/scenes/<id>.json,
 * src/story/sceneFile.ts), made in the scene editor (?edit) or by hand; every
 * file there is picked up. Scenes are built out of order: put a scene's id in
 * ORDER where it falls in the story, whether the ones around it exist yet or
 * not (a file not in ORDER comes after the rest).
 */
import type { SceneDef } from '../scene';
import { validateScene, type SceneFile } from '../sceneFile';
import { sceneFromFile } from '../sceneScript';

/** Campaign order, by id. */
const ORDER = ['prologue', 'orientation', 'trail', 'first-smoke'];

const files = import.meta.glob<SceneFile>('../../data/scenes/*.json', { eager: true, import: 'default' });

/** The scene files, in campaign order. */
export const sceneFiles: SceneFile[] = Object.values(files).sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));

function rank(id: string): number {
  const i = ORDER.indexOf(id);
  return i < 0 ? ORDER.length : i;
}

const ids = new Set(sceneFiles.map((f) => f.id));
for (const f of sceneFiles) {
  const errs = validateScene(f, { scenes: ids });
  if (errs.length) throw new Error(`Scene "${f.id}" (src/data/scenes/${f.id}.json):\n  ${errs.join('\n  ')}`);
}

export const scenes: SceneDef[] = sceneFiles.map(sceneFromFile);

export const sceneOrder = scenes.map((s) => s.id);

export function sceneById(id: string): SceneDef | undefined {
  return scenes.find((s) => s.id === id);
}
