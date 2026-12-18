import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The app's land code (../src/data/land) imports geotiff: resolve it from the Worker's own dependencies.
const here = path.dirname(fileURLToPath(import.meta.url))
export default defineConfig({
  resolve: { alias: { geotiff: path.join(here, 'node_modules', 'geotiff') } },
})
