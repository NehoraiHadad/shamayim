/** Accept a dry gauge, but never convert a blank, a sentinel or an absent sample to zero. */
export function mm(raw: unknown): number | null {
  const n = typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : raw
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}
