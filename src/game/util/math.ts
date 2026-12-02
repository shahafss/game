/**
 * Lightweight math helpers for the simulation loop.
 * Kept allocation-free: the nearest-enemy search returns null or an index
 * into the caller's array so we never produce new objects per frame.
 */

export interface Point2 {
  x: number
  y: number
}

export const distanceSquared = (a: Point2, b: Point2): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  return dx * dx + dy * dy
}

/**
 * Nearest-within-radius search. Iterates the candidates array and returns
 * the closest alive entity, or null. The `positionOf` callback decouples
 * the caller's entity shape from Point2 (e.g. Enemy stores its position
 * on `.sprite`), and `isAlive` filters out pooled-but-inactive slots
 * without allocating a filtered array.
 *
 * Distance formula: d = sqrt((x2-x1)^2 + (y2-y1)^2). We only compare
 * squared distances here so no sqrt is needed in the hot path.
 */
export const nearest = <T>(
  origin: Point2,
  candidates: readonly T[],
  isAlive: (candidate: T) => boolean,
  positionOf: (candidate: T) => Point2,
  maxRangeSq = Number.POSITIVE_INFINITY
): T | null => {
  let best: T | null = null
  let bestDistSq = maxRangeSq
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]
    if (!isAlive(c)) continue
    const pos = positionOf(c)
    const dx = pos.x - origin.x
    const dy = pos.y - origin.y
    const d = dx * dx + dy * dy
    if (d < bestDistSq) {
      bestDistSq = d
      best = c
    }
  }
  return best
}

interface TargetLike {
  alive: boolean
  readonly sprite: Point2
}

/**
 * Minimal duck-typed shape satisfied by both Enemy and Boss. Keeps the attack systems decoupled
 * from the concrete entity types.
 */
export type Targetable = TargetLike

/**
 * Feature 040 Revision 3 (research R23): what a locked volley arrow holds, a target that also
 * counts its spawns (pooled entities are reused, so the lock also stores the count at the attack
 * and breaks when it changes). Satisfied by both Enemy and Boss.
 */
export type LockableTarget = Targetable & { readonly spawnCount: number }

const isTargetAlive = (candidate: TargetLike): boolean => candidate.alive
const targetPosition = (candidate: TargetLike): Point2 => candidate.sprite

/**
 * Nearest alive target within range across regular enemies and bosses, by
 * squared distance. Bosses get no priority; ties go to the regular enemy.
 * Allocation-free.
 */
export const nearestTarget = <T extends TargetLike>(
  origin: Point2,
  enemies: readonly T[],
  bosses: readonly T[],
  rangeSq: number
): T | null => {
  const nearestEnemy = nearest(origin, enemies, isTargetAlive, targetPosition, rangeSq)
  const nearestBoss = nearest(origin, bosses, isTargetAlive, targetPosition, rangeSq)
  if (!nearestEnemy) return nearestBoss
  if (!nearestBoss) return nearestEnemy
  return distanceSquared(origin, nearestBoss.sprite) < distanceSquared(origin, nearestEnemy.sprite)
    ? nearestBoss
    : nearestEnemy
}

/**
 * Nearest alive target within range that is not in `excluded` (the sprites a projectile already
 * hit), across regular enemies and bosses. Ties go to the regular enemy, as in nearestTarget.
 * Allocation-free: no closures or arrays are created per call.
 */
export const nearestUnhitTarget = <T extends TargetLike>(
  origin: Point2,
  enemies: readonly T[],
  bosses: readonly T[],
  maxDistSq: number,
  excluded: ReadonlySet<unknown>
): T | null => {
  const nearestEnemy = nearestUnexcluded(origin, enemies, maxDistSq, excluded)
  const nearestBoss = nearestUnexcluded(origin, bosses, maxDistSq, excluded)
  if (!nearestEnemy) return nearestBoss
  if (!nearestBoss) return nearestEnemy
  return distanceSquared(origin, nearestBoss.sprite) < distanceSquared(origin, nearestEnemy.sprite)
    ? nearestBoss
    : nearestEnemy
}

const nearestUnexcluded = <T extends TargetLike>(
  origin: Point2,
  candidates: readonly T[],
  maxDistSq: number,
  excluded: ReadonlySet<unknown>
): T | null => {
  let best: T | null = null
  let bestDistSq = maxDistSq
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]
    if (!candidate.alive) continue
    if (excluded.has(candidate.sprite)) continue
    const dx = candidate.sprite.x - origin.x
    const dy = candidate.sprite.y - origin.y
    const distSq = dx * dx + dy * dy
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      best = candidate
    }
  }
  return best
}
