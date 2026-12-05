/**
 * Lightweight math helpers for the simulation loop.
 * Kept allocation-free: the nearest-target searches return null or an entry
 * of the caller's array so we never produce new objects per frame.
 */

import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

export interface Point2 {
  x: number
  y: number
}

export const distanceSquared = (a: Point2, b: Point2): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  return dx * dx + dy * dy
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

/**
 * Nearest alive target within range (strict) and inside the visible `view` (edges inclusive;
 * feature 043, FR-019) across regular enemies and bosses, by squared distance. Bosses get no
 * priority; ties go to the regular enemy. Allocation-free: no closures or arrays per call.
 */
export const nearestTarget = <T extends TargetLike>(
  origin: Point2,
  enemies: readonly T[],
  bosses: readonly T[],
  rangeSq: number,
  view: ViewRect
): T | null => {
  const nearestEnemy = nearestInView(origin, enemies, rangeSq, view, null)
  const nearestBoss = nearestInView(origin, bosses, rangeSq, view, null)
  if (!nearestEnemy) return nearestBoss
  if (!nearestBoss) return nearestEnemy
  return distanceSquared(origin, nearestBoss.sprite) < distanceSquared(origin, nearestEnemy.sprite)
    ? nearestBoss
    : nearestEnemy
}

/**
 * Nearest alive target within range and inside the visible `view` that is not in `excluded` (the
 * sprites a projectile already hit), across regular enemies and bosses. Ties go to the regular
 * enemy, as in nearestTarget. Allocation-free: no closures or arrays are created per call.
 */
export const nearestUnhitTarget = <T extends TargetLike>(
  origin: Point2,
  enemies: readonly T[],
  bosses: readonly T[],
  maxDistSq: number,
  excluded: ReadonlySet<unknown>,
  view: ViewRect
): T | null => {
  const nearestEnemy = nearestInView(origin, enemies, maxDistSq, view, excluded)
  const nearestBoss = nearestInView(origin, bosses, maxDistSq, view, excluded)
  if (!nearestEnemy) return nearestBoss
  if (!nearestBoss) return nearestEnemy
  return distanceSquared(origin, nearestBoss.sprite) < distanceSquared(origin, nearestEnemy.sprite)
    ? nearestBoss
    : nearestEnemy
}

/**
 * The scan of both helpers above: the nearest alive candidate closer than `maxDistSq` (strict),
 * inside `view` and, when `excluded` is given, whose sprite is not in it. A direct loop, so the
 * view test needs no callback (feature 043, research R7).
 */
const nearestInView = <T extends TargetLike>(
  origin: Point2,
  candidates: readonly T[],
  maxDistSq: number,
  view: ViewRect,
  excluded: ReadonlySet<unknown> | null
): T | null => {
  let best: T | null = null
  let bestDistSq = maxDistSq
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]
    if (!candidate.alive) continue
    const sprite = candidate.sprite
    if (!isInView(sprite.x, sprite.y, view)) continue
    if (excluded !== null && excluded.has(sprite)) continue
    const dx = sprite.x - origin.x
    const dy = sprite.y - origin.y
    const distSq = dx * dx + dy * dy
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      best = candidate
    }
  }
  return best
}
