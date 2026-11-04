// Fitting a picture into a square cell (feature 025, contracts/build-script.md "Pure parts"). Pure:
// no image IO; build.ts resizes and composites with sharp.

export interface FitResult {
  // The scaled size in whole pixels
  width: number
  height: number
  // Where the scaled picture's top-left corner sits in the cell
  left: number
  top: number
}

// Scales a w x h picture, keeping its aspect, so its longer side is the cell minus `padding` (a
// fraction of the cell, left empty on each side), and centres it. The result always fits the cell.
export function fitBox(w: number, h: number, cell: number, padding: number): FitResult {
  if (!(w > 0) || !(h > 0)) throw new Error(`Cannot fit an empty picture (${w}x${h})`)
  const available = cell * (1 - 2 * padding)
  const scale = available / Math.max(w, h)
  const width = Math.min(cell, Math.max(1, Math.round(w * scale)))
  const height = Math.min(cell, Math.max(1, Math.round(h * scale)))
  return {
    width,
    height,
    left: Math.floor((cell - width) / 2),
    top: Math.floor((cell - height) / 2),
  }
}
