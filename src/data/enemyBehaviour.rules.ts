import type { EnemyArchetype, EnemyArchetypeStats } from "@/data/enemies.config"
import {
  BOMBER_BLAST_RADIUS_PX,
  BOMBER_FLASH_MS,
  BOMBER_PRIME_DISTANCE_PX,
  SHAMAN_FIRE_INTERVAL_MS,
  SHAMAN_FIRE_RANGE_PX,
  SHAMAN_KEEP_DISTANCE_PX,
  SHAMAN_RETREAT_PX,
  SHIELD_HALF_ARC_RAD,
  SPLITTER_COPIES,
  SPLITTER_COPY_HP_SHARE,
  SPLITTER_COPY_OFFSET_PX,
  SWARMER_GROUP_RADIUS_PX,
} from "@/data/enemyTypes.config"

// Feature 016 T005 (research R6-R9; contracts/rules.md): pure behaviour rules of the special
// enemy types. No Phaser. No function allocates except `splitterCopyStats`, which returns a new object and is
// called only on a splitter death or a DEV spawn; the others write into caller objects/arrays.

const TWO_PI = Math.PI * 2
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5))

export interface VelocityOut {
  vx: number
  vy: number
}

/**
 * Velocity of a ranged enemy. (dx, dy) points from the enemy to the hero. Beyond the keep
 * distance it chases at `speed` plus the separation push when chasing, below the retreat threshold it backs directly away at `speed`,
 * and in between it only gets the separation push.
 */
export const composeRangedVelocity = (
  dx: number,
  dy: number,
  distSq: number,
  speed: number,
  sepX: number,
  sepY: number,
  out: VelocityOut,
): void => {
  const farSq = SHAMAN_KEEP_DISTANCE_PX * SHAMAN_KEEP_DISTANCE_PX
  const nearSq = SHAMAN_RETREAT_PX * SHAMAN_RETREAT_PX
  if (distSq > nearSq && distSq <= farSq) {
    out.vx = sepX
    out.vy = sepY
    return
  }
  if (distSq <= 0) {
    out.vx = sepX
    out.vy = sepY
    return
  }
  const scale = (distSq > farSq ? speed : -speed) / Math.sqrt(distSq)
  // User decision 2026-10-30: a chasing shaman gets the separation push; a retreating one does not
  // (it never moves faster than speed).
  const push = distSq > farSq
  out.vx = dx * scale + (push ? sepX : 0)
  out.vy = dy * scale + (push ? sepY : 0)
}

export type BomberState = "approach" | "priming"

export interface BomberStepState {
  state: BomberState
  remainingMs: number
}

/**
 * Advances the bomber. Returns "blast" on the frame the flash ends. A frozen bomber's flash is
 * paused, and priming continues even when the hero walks away.
 */
export const bomberStep = (
  state: BomberStepState,
  distSq: number,
  deltaMs: number,
  frozen: boolean,
): "none" | "blast" => {
  if (state.state === "approach") {
    if (distSq <= BOMBER_PRIME_DISTANCE_PX * BOMBER_PRIME_DISTANCE_PX) {
      state.state = "priming"
      state.remainingMs = BOMBER_FLASH_MS
    }
    return "none"
  }
  if (frozen) return "none"
  state.remainingMs -= deltaMs
  if (state.remainingMs <= 0) {
    state.remainingMs = 0
    return "blast"
  }
  return "none"
}

/** True when the offset from the blast centre is inside the blast radius. */
export const blastHits = (dx: number, dy: number): boolean =>
  dx * dx + dy * dy <= BOMBER_BLAST_RADIUS_PX * BOMBER_BLAST_RADIUS_PX

export interface ShamanFireState {
  timerMs: number
}

/**
 * Counts the fire timer up while not frozen. At the full interval and inside the fire range it
 * returns "fire" and resets; out of range the timer holds at the full interval.
 */
export const shamanFireStep = (
  state: ShamanFireState,
  distSq: number,
  deltaMs: number,
  frozen: boolean,
): "none" | "fire" => {
  if (frozen) return "none"
  state.timerMs += deltaMs
  if (state.timerMs < SHAMAN_FIRE_INTERVAL_MS) return "none"
  if (distSq <= SHAMAN_FIRE_RANGE_PX * SHAMAN_FIRE_RANGE_PX) {
    state.timerMs = 0
    return "fire"
  }
  state.timerMs = SHAMAN_FIRE_INTERVAL_MS
  return "none"
}

/** Wraps an angle into (-PI, PI]. */
const wrapAngle = (angle: number): number => {
  let wrapped = angle
  while (wrapped > Math.PI) wrapped -= TWO_PI
  while (wrapped <= -Math.PI) wrapped += TWO_PI
  return wrapped
}

/** Turns `facing` toward `targetAngle` by at most maxRadPerSec x dt, the short way round. */
export const turnToward = (
  facing: number,
  targetAngle: number,
  maxRadPerSec: number,
  dtSeconds: number,
): number => {
  const difference = wrapAngle(targetAngle - facing)
  const maxStep = maxRadPerSec * dtSeconds
  if (Math.abs(difference) <= maxStep) return wrapAngle(targetAngle)
  return wrapAngle(facing + (difference > 0 ? maxStep : -maxStep))
}

/** True when a projectile moving along (dirX, dirY) arrives inside the front arc of the shield. */
export const shieldBlocks = (facingRad: number, dirX: number, dirY: number): boolean => {
  const length = Math.sqrt(dirX * dirX + dirY * dirY)
  if (length <= 0) return false
  const towardFront = -(Math.cos(facingRad) * dirX + Math.sin(facingRad) * dirY)
  return towardFront >= Math.cos(SHIELD_HALF_ARC_RAD) * length
}

/** floor(total / copies) each; the remainder goes to the last copy. */
export const splitShare = (total: number, copies: number, index: number): number => {
  const base = Math.floor(total / copies)
  return index === copies - 1 ? total - base * (copies - 1) : base
}

/**
 * Stats of splitter copy `index` (0..SPLITTER_COPIES-1): HP is 30% of the parent's maximum HP, XP
 * and gold are the parent's value split by `splitShare`; damage and speed come from the scaled
 * `splitterCopy` stats of the current stage time. One object per copy, on a death or a DEV spawn
 * only (never per frame).
 */
export const splitterCopyStats = (
  parentMaxHp: number,
  parentXp: number,
  parentGold: number,
  scaledCopy: EnemyArchetypeStats,
  index: number
): EnemyArchetypeStats => ({
  hp: Math.round(SPLITTER_COPY_HP_SHARE * parentMaxHp),
  damage: scaledCopy.damage,
  moveSpeed: scaledCopy.moveSpeed,
  xpValue: splitShare(parentXp, SPLITTER_COPIES, index),
  goldValue: splitShare(parentGold, SPLITTER_COPIES, index),
})

/** Three fixed copy offsets at angles 90, 210 and 330 degrees. */
export const SPLITTER_COPY_OFFSETS: readonly { readonly x: number; readonly y: number }[] =
  Object.freeze(
    Array.from({ length: SPLITTER_COPIES }, (_, index) => {
      const angle = Math.PI / 2 + (index * TWO_PI) / SPLITTER_COPIES
      return Object.freeze({
        x: Math.cos(angle) * SPLITTER_COPY_OFFSET_PX,
        y: Math.sin(angle) * SPLITTER_COPY_OFFSET_PX,
      })
    }),
  )

/** Writes `count` deterministic points (golden-angle spiral) within the swarmer group radius. */
export const swarmerOffsets = (count: number, outX: Float32Array, outY: Float32Array): void => {
  for (let index = 0; index < count; index++) {
    const radius = SWARMER_GROUP_RADIUS_PX * Math.sqrt((index + 0.5) / count)
    const angle = index * GOLDEN_ANGLE_RAD
    outX[index] = Math.cos(angle) * radius
    outY[index] = Math.sin(angle) * radius
  }
}

/** Share of the gear drop chance: splitter 0 (no roll), splitterCopy 1/3, every other type 1. */
export const gearChanceShare = (archetype: EnemyArchetype): number => {
  if (archetype === "splitter") return 0
  if (archetype === "splitterCopy") return 1 / SPLITTER_COPIES
  return 1
}
