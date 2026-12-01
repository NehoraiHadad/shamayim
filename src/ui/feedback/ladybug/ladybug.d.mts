/** Types for the generated anidoodle module beside this file (hosts/interactive.ts in anidoodle 0.10.1). */
export interface LadybugController {
  ready: Promise<void>
  setState(name: string): void
  pause(): void
  play(): void
  readonly paused: boolean
  destroy(): void
}

export interface MountOptions {
  /** Where `data-anidoodle` targets are looked for. */
  root?: ParentNode
  /** Device px per logical px, at most. */
  maxScale?: number
  pauseControl?: boolean
  state?: string
}

export const piece: unknown
export function mount(el: HTMLElement, piece: unknown, opts?: MountOptions): LadybugController
export function define(pieces: Record<string, unknown>, tag?: string): void
