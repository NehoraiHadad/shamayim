/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { build, defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Chrome's explicit compile hint (`//# allFunctionsCalledOnLoad` as a script's first line): every function of the canvas
 * scene's chunk is called while its first scene is built, so V8 compiles them all as the chunk loads (off the main thread
 * while it streams) instead of one by one on first call. Measured on the scene model (`src/scene/model/*`, which carry
 * the same line for the dev server): its cold run at Shadmot 12–15 → 6–8 ms, Tel Aviv 18–32 → 7–17 (CPU ×4). Other browsers read a comment.
 */
const compileHint = (): Plugin => ({
  name: 'scene-compile-hint',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk' && chunk.name === 'CanvasScene' && !chunk.code.startsWith('//# allFunctionsCalledOnLoad')) {
        chunk.code = `//# allFunctionsCalledOnLoad\n${chunk.code}`
      }
    }
  },
})

/**
 * The faces the first screen sets (the hero's Karantina digits, Assistant's Hebrew at 400 and 600, Frank Ruhl's Hebrew
 * at 500 for the place and the sentence), preloaded so they load beside the app's script rather than once it has run
 * and laid the text out (a late swap). The other subsets load on demand, as their unicode-range asks.
 */
const FIRST_FACES = /^assets\/(karantina-latin-700|assistant-hebrew-(400|600)|frank-ruhl-libre-hebrew-500)-normal-[\w-]+\.woff2$/
const preloadFonts = (): Plugin => {
  let base = '/'
  return {
    name: 'preload-first-fonts',
    apply: 'build',
    configResolved(config) { base = config.base },
    transformIndexHtml: {
      order: 'post',
      handler(_, ctx) {
        return Object.keys(ctx.bundle ?? {}).filter((file) => FIRST_FACES.test(file)).sort().map((file) => ({
          tag: 'link', injectTo: 'head' as const,
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `${base}${file}`, crossorigin: '' },
        }))
      },
    },
  }
}

/**
 * The canvas scene's chunk (and what it imports beside the entry), asked for with the page at low priority: it fills the
 * link's idle time while the app's script is parsed and run, instead of being asked for once that is done.
 */
const preloadScene = (): Plugin => {
  let base = '/'
  return {
    name: 'preload-scene',
    apply: 'build',
    configResolved(config) { base = config.base },
    transformIndexHtml: {
      order: 'post',
      handler(_, ctx) {
        const chunks = Object.values(ctx.bundle ?? {}).filter((c) => c.type === 'chunk')
        const scene = chunks.find((c) => c.name === 'CanvasScene'), entry = chunks.find((c) => c.isEntry)
        if (!scene || !entry) return []
        const loaded = new Set([entry.fileName, ...entry.imports])
        return [scene.fileName, ...scene.imports].filter((file) => !loaded.has(file)).map((file) => ({
          tag: 'link', injectTo: 'head' as const,
          attrs: { rel: 'modulepreload', href: `${base}${file}`, crossorigin: '', fetchpriority: 'low' },
        }))
      },
    },
  }
}

/**
 * The service worker's own part of the morning summary (`src/morning/pushWorker.ts`), as one classic script beside the
 * generated `sw.js`, which imports it. Its name is fixed, so `public/_headers` keeps it from being cached.
 */
const PUSH_WORKER = 'push-worker.js'
const morningWorker = (): Plugin => {
  let mode = 'production', base = '/'
  return {
    name: 'morning-worker',
    apply: 'build',
    configResolved(config) { mode = config.mode; base = config.base },
    async generateBundle() {
      const built = await build({
        configFile: false, mode, base, publicDir: false, logLevel: 'warn',
        build: { write: false, lib: { entry: 'src/morning/pushWorker.ts', formats: ['iife'], name: 'morning', fileName: () => PUSH_WORKER } },
      })
      const outputs = (Array.isArray(built) ? built : [built]).flatMap((b) => 'output' in b ? b.output : [])
      if (outputs.length !== 1 || outputs[0].type !== 'chunk') this.error(`${PUSH_WORKER} must be one script`)
      else this.emitFile({ type: 'asset', fileName: PUSH_WORKER, source: outputs[0].code })
    },
  }
}

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  // The build a feedback report came from (src/data/feedbackContext.ts): the commit Workers Builds deploys, else "dev".
  define: { __APP_BUILD__: JSON.stringify(process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 7) ?? 'dev') },
  // Nested worktrees contain entire copies of the app. Watching them slows local startup.
  server: { watch: { ignored: ['**/.claude/**'] } },
  optimizeDeps: { entries: ['index.html', 'scene.html'] },
  plugins: [
    compileHint(),
    preloadFonts(),
    preloadScene(),
    react(),
    morningWorker(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'שמיים — מזג אוויר',
        short_name: 'שמיים',
        description: 'מזג האוויר המדויק למקום שלך, בעברית ברורה',
        lang: 'he',
        dir: 'rtl',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#070B1E',
        theme_color: '#131C3F',
        start_url: '.',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        importScripts: [PUSH_WORKER],
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        // Keep the map renderer off the network until the overhead page is opened, and the satellite reader (GeoTIFF and
        // its decoders) until a turning view asks for this week's land colours.
        // Nor the fonts' latin-ext subsets: no text the app sets falls in their unicode-range (the Hebrew, Latin and
        // digit subsets cover it), so the browser never asks for them; a stray glyph still loads them from the network.
        globIgnores: ['**/maplibre-gl-*.{js,css}', '**/{geotiff,pako.esm,lerc,basedecoder,deflate,jpeg,lzw,packbits,raw,webimage}-*.js',
          '**/*-latin-ext-*.woff2',
          // Nor the page's own painters: the paint worker carries its own, and only a page without one loads these (kept below).
          '**/painters-*.js', PUSH_WORKER],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/v1\//],
        runtimeCaching: [{
          urlPattern: /\/assets\/painters-/,
          handler: 'CacheFirst',
          options: { cacheName: 'page-painters', expiration: { maxEntries: 1 } },
        }, {
          urlPattern: /\/data\/landmarks\//,
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'landmark-data' },
        }, {
          urlPattern: /\/data\/city\//,
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'city-data' },
        }, {
          urlPattern: /\/data\/land\//,
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'land-data' },
        }, {
          // Its addresses carry the tiles' version: an older build's entries are never asked for again, and fall out here.
          urlPattern: /\/data\/village\//,
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'village-data', expiration: { maxEntries: 60 } },
        }],
      },
    }),
  ],
  test: {
    environment: 'node',
    // The scene-model suites build whole worlds from fixtures (1-5 s a test on a shared CI runner); speed is gated by test:perf, not here.
    testTimeout: 30_000,
    include: ['src/**/*.test.ts', 'scripts/city/**/*.test.ts', 'scripts/village/**/*.test.ts'],
  },
})
