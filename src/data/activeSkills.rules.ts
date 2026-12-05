import {
  BOOMERANG_OUT_END_SPEED_FACTOR,
  CATCH_RADIUS_PX,
  METEOR_SHADOW_ALPHA_END,
  METEOR_SHADOW_ALPHA_START,
  METEOR_SHADOW_SCALE_END,
  METEOR_SHADOW_SCALE_START,
  TYPHOON,
  WARD_SPARK_REHIT_TURN,
} from "@/data/activeSkills.config"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

// Pure maths of the active skills (feature 028, research R4): the fan of a volley, the boomerang's
// path, the tick timing of a pool and Meteor Strike's aim and fall. No Phaser import; nothing here allocates.

const DEG_TO_RAD = Math.PI / 180
const FULL_CIRCLE_DEG = 360

/**
 * Angle of the index-th projectile of a volley, radians. One projectile flies along `baseAngle`; a
 * spread of 360 degrees or more is an even ring that ignores `baseAngle`; anything else is a fan
 * centred on `baseAngle`.
 */
export const fanAngle = (
  index: number,
  count: number,
  spreadDeg: number,
  baseAngle: number
): number => {
  if (count <= 1) return baseAngle
  if (spreadDeg >= FULL_CIRCLE_DEG) return (index / count) * Math.PI * 2
  const spreadRad = spreadDeg * DEG_TO_RAD
  return baseAngle - spreadRad / 2 + (spreadRad / (count - 1)) * index
}

/** The velocity a boomerang should have now; written into a caller-owned object. */
export interface BoomerangVelocity {
  vx: number
  vy: number
  /** True once the throw is over and the boomerang flies back. */
  returning: boolean
  /** True when it is back within the catch radius (velocity is zero). */
  caught: boolean
}

/**
 * One step of a boomerang's path. Out phase (`elapsedMs < outMs`): along the throw direction,
 * slowing down linearly from `speed` to `speed * BOOMERANG_OUT_END_SPEED_FACTOR`. Back phase: straight
 * at the home point at `returnSpeed`, caught within CATCH_RADIUS_PX of it.
 */
export const boomerangStep = (
  elapsedMs: number,
  outMs: number,
  outDirX: number,
  outDirY: number,
  speed: number,
  returnSpeed: number,
  x: number,
  y: number,
  homeX: number,
  homeY: number,
  out: BoomerangVelocity
): void => {
  if (elapsedMs < outMs) {
    const progress = outMs > 0 ? elapsedMs / outMs : 1
    const outSpeed = speed * (1 - (1 - BOOMERANG_OUT_END_SPEED_FACTOR) * progress)
    out.vx = outDirX * outSpeed
    out.vy = outDirY * outSpeed
    out.returning = false
    out.caught = false
    return
  }
  out.returning = true
  const dx = homeX - x
  const dy = homeY - y
  const distance = Math.sqrt(dx * dx + dy * dy)
  if (distance <= CATCH_RADIUS_PX) {
    out.vx = 0
    out.vy = 0
    out.caught = true
    return
  }
  out.vx = (dx / distance) * returnSpeed
  out.vy = (dy / distance) * returnSpeed
  out.caught = false
}

/**
 * How many ticks (at tickMs, 2 * tickMs, ...) fall in the step that ended at `elapsedMs` and was
 * `stepMs` long. A step that starts before zero counts from zero.
 */
export const ticksDue = (elapsedMs: number, stepMs: number, tickMs: number): number => {
  if (tickMs <= 0) return 0
  const startMs = Math.max(0, elapsedMs - stepMs)
  return Math.max(0, Math.floor(elapsedMs / tickMs) - Math.floor(startMs / tickMs))
}

/**
 * The centres of the `wanted` fullest cells of a square grid centred on (originX, originY), most
 * crowded first; ties go to the cell nearest to the origin. Each point counts `weights[i]` (an
 * enemy 1, a boss BOSS_CELL_WEIGHT); a point outside the visible `view` (edges inclusive) counts
 * nothing (feature 043, FR-019, research R7). Writes x, y pairs into `out` and returns how many
 * cells were written (0 when the grid is empty). `counts` is scratch for at least
 * (2 * halfSizePx / cellPx)^2 cells. Nothing here allocates.
 */
export const densestCells = (
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  weights: ArrayLike<number>,
  pointCount: number,
  originX: number,
  originY: number,
  halfSizePx: number,
  cellPx: number,
  counts: Int32Array,
  out: Float64Array,
  wanted: number,
  view: ViewRect
): number => {
  const cellsPerSide = Math.ceil((halfSizePx * 2) / cellPx)
  const totalCells = cellsPerSide * cellsPerSide
  const minX = originX - halfSizePx
  const minY = originY - halfSizePx
  counts.fill(0, 0, totalCells)
  for (let i = 0; i < pointCount; i++) {
    const pointX = xs[i]
    const pointY = ys[i]
    if (!isInView(pointX, pointY, view)) continue
    const cellX = Math.floor((pointX - minX) / cellPx)
    const cellY = Math.floor((pointY - minY) / cellPx)
    if (cellX < 0 || cellY < 0 || cellX >= cellsPerSide || cellY >= cellsPerSide) continue
    counts[cellY * cellsPerSide + cellX] += weights[i]
  }
  let written = 0
  while (written < wanted) {
    let bestIndex = -1
    let bestCount = 0
    let bestDistSq = Number.POSITIVE_INFINITY
    for (let index = 0; index < totalCells; index++) {
      const count = counts[index]
      if (count <= 0 || count < bestCount) continue
      const cellX = index % cellsPerSide
      const cellY = (index - cellX) / cellsPerSide
      const dx = minX + (cellX + 0.5) * cellPx - originX
      const dy = minY + (cellY + 0.5) * cellPx - originY
      const distSq = dx * dx + dy * dy
      if (count > bestCount || distSq < bestDistSq) {
        bestIndex = index
        bestCount = count
        bestDistSq = distSq
      }
    }
    if (bestIndex < 0) break
    const bestCellX = bestIndex % cellsPerSide
    const bestCellY = (bestIndex - bestCellX) / cellsPerSide
    out[written * 2] = minX + (bestCellX + 0.5) * cellPx
    out[written * 2 + 1] = minY + (bestCellY + 0.5) * cellPx
    counts[bestIndex] = 0
    written += 1
  }
  return written
}

/** A point; the rules take and write plain {x, y} objects (no Phaser import). */
export interface Point2 {
  x: number
  y: number
}

/**
 * Where a meteor is at `progress` (0 to 1): a straight line from the target plus the fall offset
 * to the target. Written into `out`.
 */
export const meteorFallPoint = (
  progress: number,
  target: Point2,
  offset: Point2,
  out: Point2
): void => {
  const remaining = 1 - Math.min(1, Math.max(0, progress))
  out.x = target.x + offset.x * remaining
  out.y = target.y + offset.y * remaining
}

/** The shadow under a falling meteor: scale and alpha ramp up linearly with the fall. */
export interface MeteorShadow {
  scale: number
  alpha: number
}

export const meteorShadowAt = (progress: number, out: MeteorShadow): void => {
  const clamped = Math.min(1, Math.max(0, progress))
  out.scale =
    METEOR_SHADOW_SCALE_START + (METEOR_SHADOW_SCALE_END - METEOR_SHADOW_SCALE_START) * clamped
  out.alpha =
    METEOR_SHADOW_ALPHA_START + (METEOR_SHADOW_ALPHA_END - METEOR_SHADOW_ALPHA_START) * clamped
}

// ─── Golden Ward sparks (data-model §5 Revision 4) ──────────────────────────────────────────────────

const FULL_TURN_RAD = Math.PI * 2
const MS_PER_SECOND = 1_000

/**
 * True when a target at `distance` from the hero can touch the orbit at all: its centre lies within
 * `reach` (spark radius + body radius) of the orbit circle. The cheap first test of the ward.
 */
export const isInWardBand = (distance: number, orbitRadius: number, reach: number): boolean =>
  Math.abs(distance - orbitRadius) <= reach

/**
 * How far (radians, 0 to PI) a spark on the orbit may be from the direction of a target and still
 * overlap it: the law of cosines on the circle overlap test. Returns -1 when no spark position
 * touches the target (outside the band) and PI when every position does (a big body on the hero).
 */
export const wardTouchHalfAngle = (
  distance: number,
  orbitRadius: number,
  reach: number
): number => {
  // A target on the hero touches every spark position when its body spans the orbit
  if (!(distance > 0)) return reach >= orbitRadius ? Math.PI : -1
  const cosine =
    (orbitRadius * orbitRadius + distance * distance - reach * reach) / (2 * orbitRadius * distance)
  if (cosine > 1) return -1
  if (cosine <= -1) return Math.PI
  return Math.acos(cosine)
}

/** Angle of the index-th of `count` evenly spaced sparks (or halo orbs) after the ring has turned `spinRad`. */
export const wardSparkAngle = (index: number, count: number, spinRad: number): number =>
  (index / count) * FULL_TURN_RAD + spinRad

/** True when the spark at `sparkAngleRad` is within `halfAngleRad` of the target direction. */
export const sparkTouchesTarget = (
  sparkAngleRad: number,
  targetAngleRad: number,
  halfAngleRad: number
): boolean => {
  if (halfAngleRad >= Math.PI) return true
  let difference = (sparkAngleRad - targetAngleRad) % FULL_TURN_RAD
  if (difference > Math.PI) difference -= FULL_TURN_RAD
  else if (difference < -Math.PI) difference += FULL_TURN_RAD
  return Math.abs(difference) <= halfAngleRad
}

/**
 * The wait (ms) before one spark may hit the same target again: WARD_SPARK_REHIT_TURN of a full turn at
 * the effective spin (`spinRadPerS` divided by the Focus cooldown factor).
 */
export const wardSparkRehitMs = (spinRadPerS: number, cooldownFactor: number): number =>
  (WARD_SPARK_REHIT_TURN * FULL_TURN_RAD * MS_PER_SECOND * cooldownFactor) / spinRadPerS

/** The re-hit rule: true when `windowMs` has passed since the last hit (-Infinity = never hit). */
export const isRehitReady = (nowMs: number, lastHitMs: number, windowMs: number): boolean =>
  nowMs - lastHitMs >= windowMs

// ─── Typhoon (data-model §5 Revision 2) ───────────────────────────────────────────────────────────

/** The number of ticks of one typhoon: at ages 0, tickMs, ... while below lifeMs. */
const TYPHOON_TICK_COUNT = Math.ceil(TYPHOON.lifeMs / TYPHOON.tickMs)

/**
 * Where a typhoon is `ageMs` after it started, as an offset from its start point: a straight line
 * in the direction (dirX, dirY) at TYPHOON.speedPxPerS. Written into `out`.
 */
export const typhoonPointAt = (ageMs: number, dirX: number, dirY: number, out: Point2): void => {
  const travelledPx = (TYPHOON.speedPxPerS * ageMs) / MS_PER_SECOND
  out.x = dirX * travelledPx
  out.y = dirY * travelledPx
}

/** How many ticks of the schedule 0, tickMs, ... (below lifeMs) have happened by `ageMs`. */
const typhoonTicksBy = (ageMs: number): number =>
  ageMs < 0 ? 0 : Math.min(Math.floor(ageMs / TYPHOON.tickMs) + 1, TYPHOON_TICK_COUNT)

/**
 * How many ticks of a typhoon fall in `(previousAgeMs, ageMs]`. The spawn frame calls it with
 * `previousAgeMs` -1 and age 0, which counts the tick at 0 ms exactly once. No tick falls at or
 * after lifeMs, so a whole life sums to 6.
 */
export const typhoonTicksDue = (previousAgeMs: number, ageMs: number): number =>
  typhoonTicksBy(ageMs) - typhoonTicksBy(previousAgeMs)
