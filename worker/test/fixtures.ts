import { readFileSync } from 'node:fs'

/** A recorded EUMETView response from `test/fixtures/` (see the README there). */
export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
}

/** A recorded JSON answer from `test/fixtures/` (see the README there). */
export function jsonFixture<T = unknown>(name: string): T {
  return JSON.parse(new TextDecoder().decode(fixture(name))) as T
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}
