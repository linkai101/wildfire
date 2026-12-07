/**
 * The fire scenes shipped in src/data/fire-scenes.json (debug presets and
 * stage states), validated on load. Pure: no Three.js.
 */
import file from '../data/fire-scenes.json';
import { validateFireScene, type FireScene, type FireSceneFile } from './fireTypes';

export const fireScenes: FireScene[] = (file as unknown as FireSceneFile).scenes.filter((s) => {
  const problems = validateFireScene(s);
  if (problems.length) console.warn(problems.join('\n'));
  return problems.length === 0;
});
