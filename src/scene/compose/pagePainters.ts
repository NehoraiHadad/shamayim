import type { painterOf } from '../paint/painters'

/**
 * The painters on the page's own thread: only where no worker paints (a browser without one, one that failed, or
 * `?paint=main`), so they are a chunk of their own that the usual start never loads.
 */
let painters: typeof painterOf | undefined
let loading: Promise<void> | undefined

/** The painters, once `loadPagePainters` has them. */
export const pagePainters = () => painters

export function loadPagePainters(): Promise<void> {
  return (loading ??= import('../paint/painters').then((module) => { painters = module.painterOf }, (error) => {
    loading = undefined
    throw error
  }))
}
