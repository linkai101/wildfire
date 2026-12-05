/**
 * Editor entry (/editor/). This is the only module on the editor page that
 * imports level.json, and it accepts its hot updates without reloading: the
 * editor's own saves rewrite the file, and the open document is the truth.
 */
import levelData from '../data/level.json';
import { assertLevel } from '../world/levelValidate';
import { Editor } from './Editor';

declare global {
  interface Window {
    __editor?: Editor;
    __editorReady?: boolean;
  }
}

const container = document.getElementById('app');
const boot = document.getElementById('boot');
if (!container) throw new Error('#app missing');

if (import.meta.hot) import.meta.hot.accept('../data/level.json', () => {});

Editor.create(container, assertLevel(levelData))
  .then((ed) => {
    boot?.remove();
    window.__editor = ed;
    ed.start();
    requestAnimationFrame(() => requestAnimationFrame(() => (window.__editorReady = true)));
  })
  .catch((err) => {
    console.error(err);
    if (boot) boot.textContent = `Failed to start the editor:\n${err instanceof Error ? err.message : String(err)}`;
  });
