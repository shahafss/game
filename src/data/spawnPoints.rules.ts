import type { Rng } from "@/data/rng"
import type { ViewRect } from "@/data/visibleView.rules"

// Feature 034 (research R5; contract C2): where an enemy may start. Pure rules (Principle IX): the
// spawn point of the stage director's regular stream, mini-boss and DEV spawns, and the clamp
// every spawn kind shares. Nothing here allocates; the result is written into a caller-owned point.
// Feature 043 (research R8; contracts/rules.md "Spawns", "Spawn details"; FR-022): the edge spawn
// point became the area spawn point: enemies start on screen or in a band just off it.

/** Enemies start at least this far inside the world border. */
export const SPAWN_WORLD_PAD_PX = 48
/** An enemy starts at least this far from the hero. */
export const MIN_SPAWN_DIST_PX = 220
/** The spawn area is the view grown by this on every side (FR-022). */
export const SPAWN_OUTER_MARGIN_PX = 100
/** Tries of an area spawn point before the push fallback. */
export const SPAWN_AREA_TRIES = 8
/** Share of the area spawn points placed on screen; the rest go to the band just off it. */
export const ON_SCREEN_SPAWN_SHARE = 0.25
/** The stand-in for a view with no size (the camera has not rendered yet): a phone portrait view. */
export const FALLBACK_VIEW_WIDTH_PX = 390
export const FALLBACK_VIEW_HEIGHT_PX = 844

// Scratch for areaSpawnPoint's stand-in view (no allocation per call).
const standInScratch: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }

/** `value` moved into `[minCoordinate, maxCoordinate]`. */
export const clampToSpawnArea = (
  value: number,
  minCoordinate: number,
  maxCoordinate: number
): number => Math.min(Math.max(value, minCoordinate), maxCoordinate)

/**
 * `view` itself when it has a size; otherwise the FALLBACK_VIEW_WIDTH_PX x FALLBACK_VIEW_HEIGHT_PX
 * view centred on the hero, written into `out` and returned. A camera that has not rendered yet
 * reports a zero-size view.
 */
export const standInView = (
  view: ViewRect,
  heroX: number,
  heroY: number,
  out: ViewRect
): ViewRect => {
  if (view.right > view.left && view.bottom > view.top) return view
  out.left = heroX - FALLBACK_VIEW_WIDTH_PX / 2
  out.top = heroY - FALLBACK_VIEW_HEIGHT_PX / 2
  out.right = heroX + FALLBACK_VIEW_WIDTH_PX / 2
  out.bottom = heroY + FALLBACK_VIEW_HEIGHT_PX / 2
  return out
}

/** How far (x, y) lies beyond `view`: the larger excess of the two axes, 0 inside the view. */
const distanceBeyondView = (x: number, y: number, view: ViewRect): number =>
  Math.max(view.left - x, x - view.right, view.top - y, y - view.bottom, 0)

/**
 * A point in the spawn area: the view (stand-in view when it has no size) grown by
 * SPAWN_OUTER_MARGIN_PX, at least MIN_SPAWN_DIST_PX + `keepOut` from the hero. `keepOut` is 0 for
 * one enemy and the group radius for a swarmer group, so every member obeys the area.
 *
 * Draws: one value picks the part (the screen below ON_SCREEN_SPAWN_SHARE, else the band), then
 * up to SPAWN_AREA_TRIES tries of 2 values `a`, `b`. Screen: x = left + a * width,
 * y = top + b * height. Band: the strips top and bottom (grown width x margin), left and right
 * (margin x view height), in that order; `a` times the total band area picks the strip by
 * cumulative area, the rest of it inside the strip (0..1) is the depth beyond the view, and `b` the
 * position along the strip. A try wins when it is far enough from the hero and, in the band, at
 * most SPAWN_OUTER_MARGIN_PX - keepOut beyond the view (on both axes, so a group in a corner of the
 * top or bottom strip stays inside too). The winner is clamped to `[minCoordinate, maxCoordinate]`;
 * if no try wins, the last one is pushed out radially to the minimum distance (and, when still too
 * far beyond the view, moved onto the view's longer axis at that distance), then clamped.
 */
export const areaSpawnPoint = (
  view: ViewRect,
  rng: Rng,
  heroX: number,
  heroY: number,
  minCoordinate: number,
  maxCoordinate: number,
  keepOut: number,
  out: { x: number; y: number }
): void => {
  const area = standInView(view, heroX, heroY, standInScratch)
  const width = area.right - area.left
  const height = area.bottom - area.top
  const margin = SPAWN_OUTER_MARGIN_PX
  const minDistance = MIN_SPAWN_DIST_PX + keepOut
  const maxBeyond = margin - keepOut
  const grownWidth = width + 2 * margin
  const horizontalStripArea = grownWidth * margin
  const verticalStripArea = margin * height
  const bandArea = 2 * horizontalStripArea + 2 * verticalStripArea

  const onScreen = rng() < ON_SCREEN_SPAWN_SHARE
  let x = heroX
  let y = heroY
  for (let attempt = 0; attempt < SPAWN_AREA_TRIES; attempt++) {
    const a = rng()
    const b = rng()
    if (onScreen) {
      x = area.left + a * width
      y = area.top + b * height
    } else {
      const position = a * bandArea
      if (position < horizontalStripArea) {
        // Top strip.
        x = area.left - margin + b * grownWidth
        y = area.top - (position / horizontalStripArea) * margin
      } else if (position < 2 * horizontalStripArea) {
        // Bottom strip.
        x = area.left - margin + b * grownWidth
        y = area.bottom + ((position - horizontalStripArea) / horizontalStripArea) * margin
      } else if (position < 2 * horizontalStripArea + verticalStripArea) {
        // Left strip.
        x = area.left - ((position - 2 * horizontalStripArea) / verticalStripArea) * margin
        y = area.top + b * height
      } else {
        // Right strip.
        const rest = position - 2 * horizontalStripArea - verticalStripArea
        x = area.right + (rest / verticalStripArea) * margin
        y = area.top + b * height
      }
    }
    const offsetX = x - heroX
    const offsetY = y - heroY
    const farEnough = offsetX * offsetX + offsetY * offsetY >= minDistance * minDistance
    if (farEnough && (onScreen || distanceBeyondView(x, y, area) <= maxBeyond)) {
      out.x = clampToSpawnArea(x, minCoordinate, maxCoordinate)
      out.y = clampToSpawnArea(y, minCoordinate, maxCoordinate)
      return
    }
  }

  // No try won: push the last one out to the minimum distance, then clamp.
  const offsetX = x - heroX
  const offsetY = y - heroY
  const distSq = offsetX * offsetX + offsetY * offsetY
  if (distSq < minDistance * minDistance) {
    const length = Math.max(1, Math.sqrt(distSq))
    x = heroX + (offsetX / length) * minDistance
    y = heroY + (offsetY / length) * minDistance
  }
  // Phase C decision (contracts/rules.md "Spawn details"): a point still too far beyond the view
  // (only a swarmer group's can be) starts on the view's longer axis instead, on the last try's
  // side, so every member starts inside the view grown by SPAWN_OUTER_MARGIN_PX.
  if (distanceBeyondView(x, y, area) > maxBeyond) {
    if (width > height) {
      x = heroX + (offsetX < 0 ? -minDistance : minDistance)
      y = heroY
    } else {
      x = heroX
      y = heroY + (offsetY < 0 ? -minDistance : minDistance)
    }
  }
  out.x = clampToSpawnArea(x, minCoordinate, maxCoordinate)
  out.y = clampToSpawnArea(y, minCoordinate, maxCoordinate)
}
