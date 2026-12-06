import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));
const MAPS_DIR = `${root}src/data/maps/`;
/** Largest level the save endpoint accepts. */
const MAX_LEVEL_BYTES = 8 * 1024 * 1024;

/**
 * Dev-only save endpoint for the editor: POST /__editor/level?map=<id> with
 * the formatted level JSON writes src/data/maps/<id>.json. The map must
 * already exist (no new files), and the body must parse as JSON with version
 * 1; the editor validates fully before sending. A production build has no
 * endpoint, so the editor downloads the file instead.
 */
function editorSave(): Plugin {
  return {
    name: 'wildfire-editor-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__editor/level', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          return res.end('POST only');
        }
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => {
          size += c.length;
          if (size <= MAX_LEVEL_BYTES) chunks.push(c);
        });
        req.on('end', () => {
          try {
            const id = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('map') ?? '';
            if (!/^[a-z0-9-]+$/.test(id) || !existsSync(`${MAPS_DIR}${id}.json`)) throw new Error(`no map "${id}"`);
            if (size > MAX_LEVEL_BYTES) throw new Error('level too large');
            const text = Buffer.concat(chunks).toString('utf8');
            const level = JSON.parse(text) as { version?: unknown };
            if (level.version !== 1) throw new Error('not a version 1 level');
            writeFileSync(`${MAPS_DIR}${id}.json`, text.endsWith('\n') ? text : `${text}\n`);
            res.statusCode = 200;
            res.end('ok');
          } catch (e) {
            res.statusCode = 400;
            res.end(e instanceof Error ? e.message : String(e));
          }
        });
      });
    },
  };
}

type Req = { url?: string; method?: string; headers: Record<string, string | string[] | undefined> };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(): void };

function redirect(res: Res, to: string): void {
  res.statusCode = 302;
  res.setHeader('Location', to);
  res.end();
}

/**
 * Routes (dev and preview; vercel.json + public/404.html do the same deployed):
 *  - `/`        the game (index.html)
 *  - `/editor`  the editor (editor.html)
 *  - `/editor/` redirects to `/editor`
 *  - any other page that does not exist redirects to `/`. Missing files
 *    (`.gltf`, `.png`...) stay real 404s, so optional-asset probes still work.
 * appType 'mpa' turns off Vite's SPA fallback, which served the game for
 * every unknown path.
 */
function routes(): Plugin {
  const pre = (req: Req, res: Res, next: () => void) => {
    const [path, query] = (req.url ?? '').split('?');
    if (path === '/editor/') return redirect(res, `/editor${query ? `?${query}` : ''}`);
    next();
  };
  /** Runs after Vite found nothing to serve. */
  const notFound = (req: Req, res: Res, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    const accept = String(req.headers.accept ?? '');
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && accept.includes('text/html') && !/\.[a-z0-9]+$/i.test(path);
    if (isPage && path !== '/') return redirect(res, '/');
    next();
  };
  return {
    name: 'wildfire-routes',
    configureServer(server) {
      server.middlewares.use(pre);
      return () => void server.middlewares.use(notFound);
    },
    configurePreviewServer(server) {
      server.middlewares.use(pre);
      return () => void server.middlewares.use(notFound);
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  server: { port: 5173 },
  plugins: [routes(), editorSave()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { input: { main: `${root}index.html`, editor: `${root}editor.html` } },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
