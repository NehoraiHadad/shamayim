import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The app's land code (../src/data/land) imports geotiff: resolve it from the Worker's own dependencies.
export default defineConfig({
  resolve: { alias: { geotiff: fileURLToPath(new URL('./node_modules/geotiff', import.meta.url)) } },
})
