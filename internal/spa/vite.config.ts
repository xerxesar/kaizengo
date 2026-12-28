import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { poCatalogPlugin } from './vite/po-plugin.ts'
import { xyflowSourcePlugin } from './vite/xyflow-source.ts'

const spaRoot = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(spaRoot, '../..')
const spaResolveFrom = resolve(spaRoot, 'src/main.tsx')

function devAutoReloadEnabled(): boolean {
  const v = (process.env.KaizenGo_DEV_AUTO_RELOAD ?? '').trim().toLowerCase()
  return v === '1' || v === 'true'
}

const devAutoReload = devAutoReloadEnabled()

/** Keep in sync with module.DevReloadScript in internal/host/module/devreload.go */
const devReloadScript = `<script>
(() => {
  let connected = false;
  const connect = () => {
    const es = new EventSource('/__kaizengo_dev/reload-sse');
    es.onopen = () => {
      connected = true;
    };
    es.onerror = () => {
      es.close();
      const wasConnected = connected;
      connected = false;
      const tick = () =>
        fetch('/health', { cache: 'no-store' })
          .then((r) => {
            if (!r.ok) throw new Error('not ready');
          })
          .then(() => {
            if (wasConnected) {
              window.dispatchEvent(new Event('kaizengo:app-updated'));
            }
            connect();
          })
          .catch(() => setTimeout(tick, 400));
      tick();
    };
  };
  connect();
})();
</script>`

/** Code under apps/…/ui lives outside the Vite root; npm deps still come from internal/spa. */
function appUiDependencies(): Plugin {
  return {
    name: 'app-ui-dependencies',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (!importer?.includes('/apps/')) return null
      if (id.startsWith('.') || id.startsWith('\0')) return null
      if (id.startsWith('@/') || id.startsWith('@apps') || id.startsWith('@automation')) return null
      return this.resolve(id, spaResolveFrom, { skipSelf: true })
    },
  }
}

/** Injects reload-on-API-restart when KaizenGo_DEV_AUTO_RELOAD=1 (make dev DEV_AUTO_RELOAD=1). */
function kaizengoDevAutoReload(): Plugin {
  if (!devAutoReload) {
    return { name: 'kaizengo-dev-auto-reload' }
  }
  return {
    name: 'kaizengo-dev-auto-reload',
    transformIndexHtml(html) {
      const idx = html.lastIndexOf('</body>')
      if (idx < 0) return html + devReloadScript
      return html.slice(0, idx) + devReloadScript + html.slice(idx)
    },
  }
}

/** POST/GET from `kaizengo dev` — refresh the active view or full browser reload. */
function kaizengoDevReload(): Plugin {
  return {
    name: 'kaizengo-dev-reload',
    apply: 'serve',
    enforce: 'pre',
    configureServer(server) {
      // App views and libraries live outside the Vite root; keep them watched.
      server.watcher.add(resolve(repoRoot, 'apps'))

      server.middlewares.use('/__kaizengo_dev/reload-view', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'POST') {
          next()
          return
        }
        // App refreshes data/specs in place; React Fast Refresh still handles TSX edits.
        server.ws.send({
          type: 'custom',
          event: 'kaizengo:app-updated',
          data: { reason: 'dev-refresh' },
        })
        res.statusCode = 204
        res.end()
      })

      server.middlewares.use('/__kaizengo_dev/reload', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'POST') {
          next()
          return
        }
        server.ws.send({ type: 'full-reload' })
        res.statusCode = 204
        res.end()
      })
    },
    handleHotUpdate({ file }) {
      // YAML edits are handled by `kaizengo dev` (regenerate + API restart + view refresh).
      if (/\.ya?ml$/i.test(file)) return []
    },
  }
}

export default defineConfig({
  base: '/app/',
  plugins: [
    xyflowSourcePlugin(spaRoot),
    appUiDependencies(),
    react(),
    tailwindcss(),
    poCatalogPlugin(repoRoot),
    kaizengoDevAutoReload(),
    kaizengoDevReload(),
  ],
  resolve: {
    dedupe: ['react', 'react-dom', 'yaml'],
    // App code under apps/*/ui resolves packages from the shell's node_modules.
    modules: [resolve(spaRoot, 'node_modules'), 'node_modules'],
    alias: {
      '@': resolve(spaRoot, 'src'),
      '@apps': resolve(repoRoot, 'apps'),
      '@automation': resolve(repoRoot, 'apps/automation/ui'),
      '@website': resolve(repoRoot, 'apps/website/ui'),
      '@xyflow/react/dist/style.css': resolve(spaRoot, 'vendor/xyflow/react/dist/style.css'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: {
      allow: [repoRoot],
    },
    proxy: {
      ...(devAutoReload
        ? {
            '/__kaizengo_dev/reload-sse': {
              target: 'http://localhost:8080',
              changeOrigin: true,
            },
          }
        : {}),
      '/graphql': { target: 'http://localhost:8080', changeOrigin: true },
      '/api': { target: 'http://localhost:8080', changeOrigin: true },
      '/auth': { target: 'http://localhost:8080', changeOrigin: true },
      '/static': { target: 'http://localhost:8080', changeOrigin: true },
      '/favicon.ico': { target: 'http://localhost:8080/static/icon.ico', changeOrigin: true },
      '/health': { target: 'http://localhost:8080', changeOrigin: true },
      '/playground': { target: 'http://localhost:8080', changeOrigin: true },
      '/apps': { target: 'http://localhost:8080', changeOrigin: true },
      '/web': { target: 'http://localhost:8080', changeOrigin: true },
    },
  },
})
