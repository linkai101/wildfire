import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

type Req = { url?: string; method?: string; headers: Record<string, string | string[] | undefined> };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(): void };

const SCENES_DIR = `${root}src/data/scenes/`;
/** Largest scene file the save endpoint takes (bytes). */
const MAX_SCENE = 2_000_000;

/**
 * Dev only: the scene editor's save. POST /__scenes/save?id=<id> with the
 * scene's JSON (as formatScene writes it) writes src/data/scenes/<id>.json.
 * The editor validates first; here only the id and that it parses are
 * checked. The write does not hot-reload the page (the editor already has
 * what it saved). A production build has no endpoint.
 */
function sceneSave(): Plugin {
  const saved = new Map<string, number>();
  return {
    name: 'wildfire-scene-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__scenes/save', (req, res) => {
        const send = (code: number, text: string) => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'text/plain');
          res.end(text);
        };
        if (req.method !== 'POST') return send(405, 'POST only');
        const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '';
        if (!/^[a-z0-9][a-z0-9-_]*$/.test(id)) return send(400, `bad id "${id}"`);
        let body = '';
        req.on('data', (c: Buffer) => {
          body += c;
          if (body.length > MAX_SCENE) req.destroy();
        });
        req.on('end', () => {
          try {
            const f = JSON.parse(body) as { id?: string };
            if (f.id !== id) return send(400, 'the id in the file does not match');
          } catch (e) {
            return send(400, `not JSON: ${(e as Error).message}`);
          }
          const file = `${SCENES_DIR}${id}.json`;
          saved.set(file, Date.now());
          writeFileSync(file, body.endsWith('\n') ? body : `${body}\n`);
          send(200, 'saved');
        });
      });
    },
    handleHotUpdate({ file }) {
      const t = saved.get(file);
      if (t !== undefined && Date.now() - t < 5000) return [];
    },
  };
}

/**
 * Routes (dev and preview; vercel.json + public/404.html do the same deployed):
 *  - `/`        the game (index.html)
 *  - any other page that does not exist redirects to `/`: a browser going
 *    there (a navigation, or a request for HTML), whatever the path looks
 *    like (`/foo`, `/foo.html`, `/foo.php`). Missing files fetched by the
 *    game (`.gltf`, `.png`... loaded without asking for HTML) stay real 404s,
 *    so optional-asset probes still work. The page then tidies its own query
 *    (src/core/pageUrl.ts).
 * appType 'mpa' turns off Vite's SPA fallback, which served the game for
 * every unknown path.
 */
function routes(): Plugin {
  /** Runs after Vite found nothing to serve. */
  const notFound = (req: Req, res: Res, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    const accept = String(req.headers.accept ?? '');
    const navigate = req.headers['sec-fetch-mode'] === 'navigate' || req.headers['sec-fetch-dest'] === 'document';
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && (navigate || accept.includes('text/html'));
    // Vite has rewritten `/` to `/index.html` by now; both are the game (the page tidies the latter to `/`).
    if (isPage && path !== '/' && path !== '/index.html') {
      res.statusCode = 302;
      res.setHeader('Location', '/');
      return res.end();
    }
    next();
  };
  return {
    name: 'wildfire-routes',
    configureServer(server) {
      return () => void server.middlewares.use(notFound);
    },
    configurePreviewServer(server) {
      return () => void server.middlewares.use(notFound);
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  server: { port: 5173 },
  plugins: [routes(), sceneSave()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { input: { main: `${root}index.html` } },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
