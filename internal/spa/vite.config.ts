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

/** POST/GET from `kaizengo dev` (R) — full browser reload. */
function kaizengoDevReload(): Plugin {
  return {
    name: 'kaizengo-dev-reload',
    apply: 'serve',
    configureServer(server) {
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
      '/graphql': { target: 'http://localhost:8080', changeOrigin: true },
      '/api': { target: 'http://localhost:8080', changeOrigin: true },
      '/auth': { target: 'http://localhost:8080', changeOrigin: true },
      '/static': { target: 'http://localhost:8080', changeOrigin: true },
      '/favicon.ico': { target: 'http://localhost:8080/static/icon.ico', changeOrigin: true },
      '/health': { target: 'http://localhost:8080', changeOrigin: true },
      '/playground': { target: 'http://localhost:8080', changeOrigin: true },
      '/apps': { target: 'http://localhost:8080', changeOrigin: true },
      '/web': { target: 'http://localhost:8080', changeOrigin: true },
      '/__kaizengo_dev': { target: 'http://localhost:8080', changeOrigin: true },
    },
  },
})
