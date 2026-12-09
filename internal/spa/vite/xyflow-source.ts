import { build } from 'esbuild'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const SYSTEM = '\0xyflow-system'
const REACT = '\0xyflow-react'

const external = [
  'react',
  'react-dom',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'classcat',
  'zustand',
  '@xyflow/system',
  'd3-drag',
  'd3-selection',
  'd3-zoom',
  'd3-interpolate',
  'd3-transition',
]

/**
 * Bundle vendored xyflow with esbuild so the browser never loads the TS barrel
 * graph. Isolated per-file transforms keep type-only names (`DimensionChange`)
 * and circular `export *` imports, which native ESM then rejects.
 */
export function xyflowSourcePlugin(spaRoot: string): Plugin {
  const systemEntry = resolve(spaRoot, 'vendor/xyflow/system/src/index.ts')
  const reactEntry = resolve(spaRoot, 'vendor/xyflow/react/src/index.ts')

  async function bundle(entry: string): Promise<string> {
    const result = await build({
      absWorkingDir: spaRoot,
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      write: false,
      jsx: 'automatic',
      platform: 'browser',
      target: 'es2022',
      sourcemap: true,
      logLevel: 'warning',
      external,
      packages: 'external',
      tsconfigRaw: JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          jsx: 'react-jsx',
          verbatimModuleSyntax: false,
          useDefineForClassFields: true,
        },
      }),
    })
    const file = result.outputFiles[0]
    if (!file) {
      throw new Error(`esbuild produced no output for ${entry}`)
    }
    return file.text
  }

  return {
    name: 'xyflow-source',
    enforce: 'pre',
    resolveId(id) {
      if (id === '@xyflow/system') return SYSTEM
      if (id === '@xyflow/react') return REACT
    },
    async load(id) {
      if (id === SYSTEM) return bundle(systemEntry)
      if (id === REACT) return bundle(reactEntry)
    },
    handleHotUpdate({ file, server }) {
      if (!file.includes(`${spaRoot}/vendor/xyflow/`) && !file.includes('/vendor/xyflow/')) {
        return
      }
      const mods = [SYSTEM, REACT].map((id) => server.moduleGraph.getModuleById(id)).filter((m) => m != null)
      for (const mod of mods) {
        server.moduleGraph.invalidateModule(mod)
      }
      return mods
    },
  }
}
