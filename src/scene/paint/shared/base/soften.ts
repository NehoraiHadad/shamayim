/*
 * The sheet's soft hand: a separable box blur, run twice per axis (close to a Gaussian), over a premultiplied RGBA grid.
 * Each row has its own radius (in cells, fractional), so the softening shrinks with perspective toward the horizon.
 * The field says where the cloud is and how thick; this draws it as soft masses, not texel edges (the owner's call).
 * Pure: the same grid and radii give the same pixels.
 */
export function soften(buf: Float32Array, cols: number, rows: number, rx: readonly number[], ry: readonly number[]) {
  const sums = new Float64Array((Math.max(cols, rows) + 1) * 4)
  // Each cell's radius split once (whole cells, the outer pair's share), not once a channel: a row's across, the
  // rows' down (the same for every column).
  const across = radii(cols), down = radii(rows)
  for (let r = 0; r < rows; r++) down.set(r, ry[r])
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < rows; r++) {
      if (!(rx[r] > 0)) continue
      for (let i = 0; i < cols; i++) across.set(i, rx[r])
      boxLine(buf, sums, r * cols * 4, 4, cols, across)
    }
    for (let c = 0; c < cols; c++) boxLine(buf, sums, c * 4, cols * 4, rows, down)
  }
}

interface Radii { r: Float64Array; whole: Int32Array; part: Float64Array; set(i: number, radius: number): void }

function radii(n: number): Radii {
  const r = new Float64Array(n), whole = new Int32Array(n), part = new Float64Array(n)
  return { r, whole, part, set(i, radius) {
    const v = Math.max(0, radius), w = Math.floor(v)
    r[i] = v; whole[i] = w; part[i] = v - w
  } }
}

/**
 * One line of `n` RGBA cells from `start`, `stride` floats apart: each cell becomes the mean over ±radius(i) cells, the
 * outermost pair weighted by the radius's fraction (no seams where it changes), with the line's ends held (no dark rim).
 */
function boxLine(buf: Float32Array, sums: Float64Array, start: number, stride: number, n: number, { r, whole, part }: Radii) {
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < n; i++) sums[(i + 1) * 4 + k] = sums[i * 4 + k] + buf[start + i * stride + k]
    const first = sums[4 + k], last = sums[n * 4 + k] - sums[(n - 1) * 4 + k]
    // The sum over the cells before `j`, the line extended by its end values on both sides.
    const before = (j: number) => j <= 0 ? j * first : j >= n ? sums[n * 4 + k] + (j - n) * last : sums[j * 4 + k]
    const cell = (j: number) => before(j + 1) - before(j)
    for (let i = 0; i < n; i++) {
      const w = whole[i], p = part[i], at = start + i * stride + k
      if (i - w - 1 > 0 && i + w + 2 < n) {
        // Inside the line: the sums as they are (the same sums `before` reads there).
        const a = sums[(i - w - 1) * 4 + k], b = sums[(i - w) * 4 + k], c = sums[(i + w + 1) * 4 + k], d = sums[(i + w + 2) * 4 + k]
        buf[at] = (c - b + p * ((b - a) + (d - c))) / (2 * r[i] + 1)
      } else buf[at] = (before(i + w + 1) - before(i - w) + p * (cell(i - w - 1) + cell(i + w + 1))) / (2 * r[i] + 1)
    }
  }
}
