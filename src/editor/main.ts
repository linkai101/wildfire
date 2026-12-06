/**
 * Editor entry (/editor?map=<id>). This is the only module on the editor page
 * that imports the world's data (src/world/maps.ts), and it accepts its hot
 * updates without reloading: the editor's own saves rewrite a map file, and
 * the open document is the truth.
 */
import { contextFor, loadWorld, resolveMapId } from '../world/maps';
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

if (import.meta.hot) import.meta.hot.accept('../world/maps', () => {});

Promise.resolve()
  .then(() => {
    const loaded = loadWorld();
    const id = resolveMapId(loaded, new URLSearchParams(location.search).get('map'));
    return Editor.create(container, { id, level: loaded.maps[id], context: contextFor(loaded, id), maps: loaded.world.maps });
  })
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
