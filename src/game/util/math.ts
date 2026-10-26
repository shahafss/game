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
