// Feature 040 (research R6, contracts/basic-attack-rules.md "Targeting"): the pure targeting and
// hit-test rules of the basic attacks (Principle IX). No Phaser, Vue or game imports, and no
// allocation per call: results go into the caller's array or object (Principle V).
// Feature 043 (FR-019, research R7): every choice takes the visible view and skips a candidate
// outside it, next to the `alive` check; the ranges are unchanged, so the view only removes targets.

import {
  ARROW_HOMING_DELAY_MS,
  ARROW_HOMING_TURN_GROWTH_DEG_PER_S2,
  ARROW_HOMING_TURN_START_DEG_PER_S,
  ARROW_LANE_MIN_TARGET_PX,
  ARROW_LANE_SPACING_PX,
  ARROW_SIDE_STEP_DEG,
  HERO_ARROW_OFFSET_PX,
} from "@/data/basicAttackCards.config"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

/** The part of an enemy or a boss these rules read. */
export interface PointTarget {
  readonly alive: boolean
  readonly sprite: { readonly x: number; readonly y: number }
}

/** A target closer than this (px) has no usable direction and is always hit by a swing. */
const ON_TOP_DISTANCE_SQ = 1

const distanceSqFrom = (originX: number, originY: number, target: PointTarget): number => {
  const offsetX = target.sprite.x - originX
  const offsetY = target.sprite.y - originY
  return offsetX * offsetX + offsetY * offsetY
}

/**
 * Inserts `candidate` into the nearest-first `out`, keeping at most `count` entries. A candidate
 * that ties with an entry goes after it, so list order decides ties.
 */
const insertNearest = <T extends PointTarget>(
  out: T[],
  originX: number,
  originY: number,
  candidate: T,
  candidateDistSq: number,
  count: number
): void => {
  let insertAt = out.length
  while (insertAt > 0 && distanceSqFrom(originX, originY, out[insertAt - 1]) > candidateDistSq) {
    insertAt--
  }
  if (insertAt >= count) return
  const lastIndex = out.length < count ? out.length : count - 1
  for (let index = lastIndex; index > insertAt; index--) out[index] = out[index - 1]
  out[insertAt] = candidate
}

const collectNearest = <T extends PointTarget>(
  out: T[],
  originX: number,
  originY: number,
  candidates: readonly T[],
  rangeSq: number,
  count: number,
  view: ViewRect,
  exclude: ReadonlySet<PointTarget> | undefined
): void => {
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]
    if (!candidate.alive) continue
    if (!isInView(candidate.sprite.x, candidate.sprite.y, view)) continue
    if (exclude !== undefined && exclude.has(candidate)) continue
    const distSq = distanceSqFrom(originX, originY, candidate)
    if (distSq > rangeSq) continue
    insertNearest(out, originX, originY, candidate, distSq, count)
  }
}

/**
 * Fills `out` (cleared first) with up to `count` alive targets within range and inside the visible
 * `view` (edges inclusive), nearest first, from enemies and bosses together, skipping `exclude`.
 * Ties keep list order (enemies before bosses). Returns how many were written.
 */
export const nearestTargetsInto = <T extends PointTarget>(
  out: T[],
  originX: number,
  originY: number,
  enemies: readonly T[],
  bosses: readonly T[],
  rangeSq: number,
  count: number,
  view: ViewRect,
  exclude?: ReadonlySet<PointTarget>
): number => {
  out.length = 0
  if (count <= 0) return 0
  collectNearest(out, originX, originY, enemies, rangeSq, count, view, exclude)
  collectNearest(out, originX, originY, bosses, rangeSq, count, view, exclude)
  return out.length
}

/**
 * The nearest alive enemy (never a boss: the caller passes enemies only) inside the visible `view`,
 * not in `exclude` and closer than the reach (strict), or null. A chain bolt hops to it.
 */
export const nextChainTarget = <T extends PointTarget>(
  fromX: number,
  fromY: number,
  enemies: readonly T[],
  exclude: ReadonlySet<PointTarget>,
  reachSq: number,
  view: ViewRect
): T | null => {
  let best: T | null = null
  let bestDistSq = reachSq
  for (let index = 0; index < enemies.length; index++) {
    const candidate = enemies[index]
    if (!candidate.alive) continue
    if (!isInView(candidate.sprite.x, candidate.sprite.y, view)) continue
    if (exclude.has(candidate)) continue
    const distSq = distanceSqFrom(fromX, fromY, candidate)
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      best = candidate
    }
  }
  return best
}

/** The scan of nearestUnchosenInto over one list; `best` is the best so far (null for none). */
const nearestUnchosenIn = <T extends PointTarget>(
  originX: number,
  originY: number,
  candidates: readonly T[],
  view: ViewRect,
  isChosen: (target: T) => boolean,
  best: T | null,
  bestDistSq: number
): T | null => {
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index]
    if (!candidate.alive) continue
    if (!isInView(candidate.sprite.x, candidate.sprite.y, view)) continue
    const distSq = distanceSqFrom(originX, originY, candidate)
    if (distSq > bestDistSq || isChosen(candidate)) continue
    best = candidate
    bestDistSq = distSq
  }
  return best
}

/**
 * Feature 043 (research R7, constitution IX; moved out of ToxicPool.ts): the nearest alive enemy
 * or boss within range (inclusive) and inside the visible `view` that `isChosen` does not mark, or
 * null. Toxic Pool calls it once per pool of a cast. A tie goes to the later candidate in list
 * order (bosses after enemies), as the pool always did. `isChosen` is the caller's own long-lived
 * function, so a call creates none.
 */
export const nearestUnchosenInto = <T extends PointTarget>(
  originX: number,
  originY: number,
  enemies: readonly T[],
  bosses: readonly T[],
  rangeSq: number,
  view: ViewRect,
  isChosen: (target: T) => boolean
): T | null => {
  const nearestEnemy = nearestUnchosenIn(originX, originY, enemies, view, isChosen, null, rangeSq)
  const enemyDistSq =
    nearestEnemy === null ? rangeSq : distanceSqFrom(originX, originY, nearestEnemy)
  return nearestUnchosenIn(originX, originY, bosses, view, isChosen, nearestEnemy, enemyDistSq)
}

/**
 * The angle offset (radians) of the k-th arrow that has no target of its own, from arrow 0's aim:
 * +1, -1, +2, -2 ... steps of `sideStepRad`.
 */
export const arrowSideOffset = (extraIndex: number, sideStepRad: number): number => {
  const steps = Math.floor(extraIndex / 2) + 1
  return (extraIndex % 2 === 0 ? steps : -steps) * sideStepRad
}

/** Where one arrow of a shot leaves (`x`, `y`) and its angle in radians, written by writeArrowLane. */
export interface ArrowLane {
  x: number
  y: number
  angle: number
}

/** The angle between side arrows that have no target of their own, in radians. */
const ARROW_SIDE_STEP_RAD = (ARROW_SIDE_STEP_DEG * Math.PI) / 180

const ARROW_LANE_MIN_TARGET_SQ = ARROW_LANE_MIN_TARGET_PX * ARROW_LANE_MIN_TARGET_PX

/**
 * Feature 040 Revision 2 (spec FR-015b, research R21): the lane of arrow `arrowIndex` (1 or more;
 * arrow 0 leaves from the base point at `firstAngle`) of a multi-arrow shot, written into `out`.
 *
 * 1. Lane units `u` = +1, -1, +2, -2 ... for arrows 1, 2, 3, 4 ...; the lane point is the base point
 *    (the bow's start point when `atBow`, else the hero's position) moved `u` x
 *    ARROW_LANE_SPACING_PX across the first direction, along (-sin, cos) of `firstAngle`.
 * 2. An arrow with a target of its own aims from its lane point at that target, unless the lane
 *    point is closer than ARROW_LANE_MIN_TARGET_PX to it (then `firstAngle`). An arrow without one
 *    gets `firstAngle` + `u` x ARROW_SIDE_STEP_DEG: it always turns toward its own lane's side and
 *    farther lanes turn more, so no untargeted arrow crosses arrow 0's path or another untargeted
 *    arrow's, whatever the number of targets.
 * 3. It leaves from the lane point, plus HERO_ARROW_OFFSET_PX along its own direction when not at
 *    the bow.
 *
 * `targetX` and `targetY` are read only when `hasTarget`. Allocates nothing.
 */
export const writeArrowLane = (
  arrowIndex: number,
  firstAngle: number,
  baseX: number,
  baseY: number,
  hasTarget: boolean,
  targetX: number,
  targetY: number,
  atBow: boolean,
  out: ArrowLane
): void => {
  const laneUnits = arrowSideOffset(arrowIndex - 1, 1)
  const laneOffset = laneUnits * ARROW_LANE_SPACING_PX
  const laneX = baseX - Math.sin(firstAngle) * laneOffset
  const laneY = baseY + Math.cos(firstAngle) * laneOffset

  let angle = firstAngle + laneUnits * ARROW_SIDE_STEP_RAD
  if (hasTarget) {
    const toTargetX = targetX - laneX
    const toTargetY = targetY - laneY
    const tooClose = toTargetX * toTargetX + toTargetY * toTargetY < ARROW_LANE_MIN_TARGET_SQ
    angle = tooClose ? firstAngle : Math.atan2(toTargetY, toTargetX)
  }

  out.angle = angle
  if (atBow) {
    out.x = laneX
    out.y = laneY
  } else {
    out.x = laneX + Math.cos(angle) * HERO_ARROW_OFFSET_PX
    out.y = laneY + Math.sin(angle) * HERO_ARROW_OFFSET_PX
  }
}

/**
 * Feature 040 Revision 3 (spec FR-015c, research R23): which of the shot's targets (nearest first)
 * arrow `arrowIndex` is locked on. An arrow with a target of its own keeps it; the arrows left
 * over take the targets in turn, nearest first (one target: every arrow; two targets and 5 arrows:
 * 0, 1, 0, 1, 0). -1 when the shot has no target.
 */
export const lockedTargetIndex = (arrowIndex: number, targetCount: number): number => {
  if (targetCount <= 0) return -1
  if (arrowIndex < targetCount) return arrowIndex
  return (arrowIndex - targetCount) % targetCount
}

const DEG_TO_RAD = Math.PI / 180
const MS_PER_SECOND = 1000
/** A target closer than this (px) to the arrow gives no direction to turn to. */
const STEER_MIN_DISTANCE_SQ = 1e-12

/**
 * Feature 040 Revision 3 (spec FR-015c, FR-015d, research R23): the new unit direction of a locked
 * arrow flying along the unit (dirX, dirY) from (x, y), after a step of `deltaMs` that brought its
 * flight to `flightMs`, toward its target at (targetX, targetY). Written into `out` (which may be
 * the caller's direction object itself).
 *
 * Until ARROW_HOMING_DELAY_MS of flight the direction is unchanged (the fan shows). After it, the
 * direction turns toward the target by at most `turnRate` x the part of the step after the delay,
 * where `turnRate` = ARROW_HOMING_TURN_START_DEG_PER_S + ARROW_HOMING_TURN_GROWTH_DEG_PER_S2 x
 * (flightMs - ARROW_HOMING_DELAY_MS) / 1000 degrees per second, and never past the target's
 * direction. A target on the arrow's own point leaves the direction unchanged. Allocates nothing.
 */
export const steerArrow = (
  dirX: number,
  dirY: number,
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  flightMs: number,
  deltaMs: number,
  out: { x: number; y: number }
): void => {
  const sinceDelayMs = flightMs - ARROW_HOMING_DELAY_MS
  const steeringMs = deltaMs < sinceDelayMs ? deltaMs : sinceDelayMs
  const toTargetX = targetX - x
  const toTargetY = targetY - y
  const distanceSq = toTargetX * toTargetX + toTargetY * toTargetY
  if (steeringMs <= 0 || distanceSq < STEER_MIN_DISTANCE_SQ) {
    out.x = dirX
    out.y = dirY
    return
  }

  const distance = Math.sqrt(distanceSq)
  const wantedX = toTargetX / distance
  const wantedY = toTargetY / distance
  const turnRateDegPerS =
    ARROW_HOMING_TURN_START_DEG_PER_S +
    (ARROW_HOMING_TURN_GROWTH_DEG_PER_S2 * sinceDelayMs) / MS_PER_SECOND
  const maxTurn = (turnRateDegPerS * DEG_TO_RAD * steeringMs) / MS_PER_SECOND
  // The signed angle from the flight to the target direction, in (-PI, PI]
  const turnNeeded = Math.atan2(dirX * wantedY - dirY * wantedX, dirX * wantedX + dirY * wantedY)
  if (Math.abs(turnNeeded) <= maxTurn) {
    out.x = wantedX
    out.y = wantedY
    return
  }

  const turn = turnNeeded > 0 ? maxTurn : -maxTurn
  const cosTurn = Math.cos(turn)
  const sinTurn = Math.sin(turn)
  const turnedX = dirX * cosTurn - dirY * sinTurn
  const turnedY = dirX * sinTurn + dirY * cosTurn
  // Renormalised, so rounding never drifts the speed over a long flight
  const length = Math.sqrt(turnedX * turnedX + turnedY * turnedY)
  out.x = turnedX / length
  out.y = turnedY / length
}

/**
 * Whether a swing hits a target at offset (dx, dy) from the hero. False beyond range; true when
 * the target is on top of the hero (closer than 1 px), on a full circle, inside the front arc
 * around the unit aim (aimX, aimY), or, with `backSlash`, inside the same arc behind the hero.
 */
export const cleaveHits = (
  dx: number,
  dy: number,
  rangeSq: number,
  cosHalfArc: number,
  aimX: number,
  aimY: number,
  backSlash: boolean,
  fullCircle: boolean
): boolean => {
  const distSq = dx * dx + dy * dy
  if (distSq > rangeSq) return false
  if (distSq < ON_TOP_DISTANCE_SQ || fullCircle) return true
  const alongAim = (dx * aimX + dy * aimY) / Math.sqrt(distSq)
  if (alongAim >= cosHalfArc) return true
  return backSlash && -alongAim >= cosHalfArc
}
