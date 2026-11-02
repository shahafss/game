import type { ViewRect } from "@/data/eventShapes.rules"

// Feature 020 T008 (research R6; data-model "Spawn view"): a look with an edge grows the camera
// bounds past the field, so the camera view can slide beyond the field near an edge. The spawn
// lines, rush starts and swarm positions are measured from the view moved back inside the field,
// which is the view the field-sized camera limits would give. Pure rule (Principle IX); it writes
// into a caller-owned rect and allocates nothing.

/** The start of a span of `length` that lies inside `[min, max]`; a longer span is centred. */
const fitStart = (start: number, length: number, min: number, max: number): number => {
  if (length >= max - min) return (min + max) / 2 - length / 2
  return Math.min(Math.max(start, min), max - length)
}

/**
 * Moves (never resizes) `view` so it lies inside `[worldMin, worldMax]` on each axis; a view wider
 * than the world is centred on it. The result is written into `out`, which is returned.
 */
export const fitViewInsideWorld = (
  view: ViewRect,
  worldMin: number,
  worldMax: number,
  out: ViewRect
): ViewRect => {
  const width = view.right - view.left
  const height = view.bottom - view.top
  const left = fitStart(view.left, width, worldMin, worldMax)
  const top = fitStart(view.top, height, worldMin, worldMax)
  out.left = left
  out.top = top
  out.right = left + width
  out.bottom = top + height
  return out
}
