import { fanAngle } from "@/data/activeSkills.rules"
import { STOP_DISTANCE } from "@/data/crowd.config"

// Feature 028 (data-model §5 "Single-target check", FR-011): the damage a skill level deals to ONE
// target a hero stands at a fixed distance from, in attack per second (at 1 atk). Test-only: it
// answers "does a higher level really hurt a lone target more", which a table of numbers cannot.

const MS_PER_SECOND = 1_000
const FULL_CIRCLE_DEG = 360

/** The distance of the lone target, game px. */
export const REF_DISTANCE_PX = 180
/** The radius of the lone target, game px. */
export const TARGET_RADIUS_PX = 14

/** Moving projectiles in a fan (Twin Fang, Shuriken, Wind Boomerang): count how many reach it. */
export interface FanRow {
  kind: "fan"
  cooldownMs: number
  multiplier: number
  count: number
  spreadDeg: number
  bodyRadiusPx: number
  /** Hits on the same target per projectile: 1, or 2 for a boomerang (out and back). */
  hitsPerProjectile: number
}

/** Fireballs and meteors: each explosion covers the target when it is within the radius. */
export interface ExplosionRow {
  kind: "explosion"
  cooldownMs: number
  multiplier: number
  /** Explosions a cast. */
  count: number
}

/** Toxic Pool: every pool of a cast ticks on the target. */
export interface PoolRow {
  kind: "pool"
  cooldownMs: number
  tickMultiplier: number
  tickMs: number
  durationMs: number
  poolsPerCast: number
}

/**
 * Golden Ward (revision 4): sparks circling the hero hit a target on the orbit once per turn each
 * (`sparkCount` of them, a turn takes 2 PI / `spinRadPerS` s); the Divine Halo adds a band that
 * hits it `bandMultiplier` once per `bandRehitMs` (`bandMultiplier` 0 below level 5).
 */
export interface WardRow {
  kind: "ward"
  sparkCount: number
  multiplier: number
  spinRadPerS: number
  bandMultiplier: number
  bandRehitMs: number
}

/**
 * Typhoon (revision 2): every `intervalMs` one typhoon leaves the hero in a random direction and
 * ticks at ages 0, tickMs, ... (while below `lifeMs`) on every target whose centre is inside its
 * circle. The lone target stands at `targetDistancePx` (the attack stop distance: enemies never
 * stand on the hero), and the rate is averaged over the random direction.
 */
export interface TyphoonRow {
  kind: "typhoon"
  intervalMs: number
  lifeMs: number
  speedPxPerS: number
  radiusPx: number
  tickMs: number
  multiplier: number
  targetDistancePx: number
}

export type SingleTargetRow = FanRow | ExplosionRow | PoolRow | WardRow | TyphoonRow

/** Directions the Typhoon average is integrated over (evenly spaced, a midpoint rule). */
const TYPHOON_DIRECTION_SAMPLES = 7_200

/** The stop distance of an attacker from the hero (a boss may stand a little closer). */
export const TYPHOON_TARGET_DISTANCE_PX = STOP_DISTANCE

/**
 * Ticks of one typhoon that find the lone target inside its circle, averaged over the random
 * direction. The target is at (d, 0); a typhoon in direction a is at speed * age * (cos a, sin a).
 */
export const typhoonTicksOnTarget = (row: TyphoonRow): number => {
  let totalTicks = 0
  for (let sample = 0; sample < TYPHOON_DIRECTION_SAMPLES; sample++) {
    const angle = ((sample + 0.5) / TYPHOON_DIRECTION_SAMPLES) * Math.PI * 2
    for (let ageMs = 0; ageMs < row.lifeMs; ageMs += row.tickMs) {
      const travelled = (row.speedPxPerS * ageMs) / MS_PER_SECOND
      const dx = row.targetDistancePx - Math.cos(angle) * travelled
      const dy = -Math.sin(angle) * travelled
      if (dx * dx + dy * dy <= row.radiusPx * row.radiusPx) totalTicks += 1
    }
  }
  return totalTicks / TYPHOON_DIRECTION_SAMPLES
}

/** How many projectiles of a fan reach the lone target: |offset| * distance < body + target radius. */
export const projectilesReachingTarget = (row: FanRow): number => {
  let reaching = 0
  for (let index = 0; index < row.count; index++) {
    // The fan is centred on the aiming line (base angle 0); a full ring still has one on the line.
    const offsetRad = fanAngle(index, row.count, row.spreadDeg, 0)
    const ringOffset =
      row.spreadDeg >= FULL_CIRCLE_DEG
        ? Math.min(offsetRad, Math.PI * 2 - offsetRad)
        : Math.abs(offsetRad)
    if (Math.abs(REF_DISTANCE_PX * Math.sin(ringOffset)) < row.bodyRadiusPx + TARGET_RADIUS_PX) {
      reaching += 1
    }
  }
  return reaching
}

/** Attack per second a lone target takes from this row. */
export const singleTargetRate = (row: SingleTargetRow): number => {
  switch (row.kind) {
    case "fan":
      return (
        (projectilesReachingTarget(row) * row.hitsPerProjectile * row.multiplier * MS_PER_SECOND) /
        row.cooldownMs
      )
    case "explosion":
      return (row.count * row.multiplier * MS_PER_SECOND) / row.cooldownMs
    case "pool":
      return (
        ((row.tickMultiplier / row.tickMs) * row.durationMs * row.poolsPerCast * MS_PER_SECOND) /
        row.cooldownMs
      )
    case "ward":
      return (
        (row.sparkCount * row.multiplier * row.spinRadPerS) / (Math.PI * 2) +
        (row.bandMultiplier * MS_PER_SECOND) / row.bandRehitMs
      )
    case "typhoon":
      return (typhoonTicksOnTarget(row) * row.multiplier * MS_PER_SECOND) / row.intervalMs
  }
}
