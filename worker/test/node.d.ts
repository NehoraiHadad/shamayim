/** The one Node API the tests use, to read recorded fixtures; the Worker's own types do not include Node's. */
declare module 'node:fs' {
  export function readFileSync(path: URL | string): Uint8Array
  export function writeFileSync(path: URL | string, data: string): void
}

/** Only to regenerate fixtures on demand (metnoFixtures.test.ts). */
declare const process: { env: Record<string, string | undefined> }

/** Vitest runs the tests as ES modules under Node, where `import.meta.url` is the test file's URL. */
interface ImportMeta {
  readonly url: string
}

/** Synthetic Deflate GeoTIFFs and gunzip in the land-near tests (landNear.test.ts). */
declare module 'node:zlib' {
  export function deflateSync(data: Uint8Array): Uint8Array
  export function gunzipSync(data: Uint8Array): Uint8Array
}

/** A real SQLite behind the morning summary's Durable Object (morning.test.ts). */
declare module 'node:sqlite' {
  export class DatabaseSync {
    constructor(path: string)
    prepare(sql: string): { all(...values: unknown[]): Record<string, unknown>[] }
  }
}
