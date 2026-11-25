import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { poCatalogPlugin } from './vite/po-plugin.ts'

const spaRoot = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(spaRoot, '../../..')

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
  plugins: [react(), tailwindcss(), poCatalogPlugin(repoRoot), kaizengoDevReload()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': resolve(spaRoot, 'src'),
      '@apps': resolve(repoRoot, 'apps'),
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
