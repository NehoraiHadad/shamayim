/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the Shamayim weather Worker, e.g. https://shamayim-weather.example.workers.dev. Unset: Open-Meteo directly. */
  readonly VITE_WEATHER_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** The commit the build came from (vite.config.ts `define`), or "dev". */
declare const __APP_BUILD__: string
