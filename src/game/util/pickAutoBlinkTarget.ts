import type { Point2 } from "@/game/util/math"

/** Axis-aligned world rectangle, in Phaser's y-down coordinates ("top" is the smaller y). */
export interface BlinkView {
  left: number
  right: number
  top: number
  bottom: number
}

export interface PickAutoBlinkTargetInput {
  /** The visible world area (the main camera's worldView). */
  view: BlinkView
  /** Distance the view is inset by on every side, so the landing stays visible. */
  margin: number
  /** The world is clamped to [-worldClamp, worldClamp] on both axes. */
  worldClamp: number
  hero: Point2
  /** Preferred minimum distance between the hero and the landing point. */
  minDistance: number
  /** Returns values in [0, 1). Injectable so tests can be deterministic. */
  random: () => number
}

/** Number of candidate points sampled before the last one is accepted as the fallback. */
const MAX_CANDIDATES = 16

const intersectWithClamp = (view: BlinkView, inset: number, worldClamp: number): BlinkView => ({
  left: Math.max(view.left + inset, -worldClamp),
  right: Math.min(view.right - inset, worldClamp),
  top: Math.max(view.top + inset, -worldClamp),
  bottom: Math.min(view.bottom - inset, worldClamp),
})

const isEmpty = (rect: BlinkView): boolean => rect.left > rect.right || rect.top > rect.bottom

const clampToWorld = (value: number, worldClamp: number): number =>
  Math.min(Math.max(value, -worldClamp), worldClamp)

/**
 * Picks where the Mage lands when Void Blink targeting times out (FR-020).
 *
 * The allowed rectangle is the view inset by `margin`, intersected with the world clamp. The
 * hero may stand outside it (the camera can be pinned at the world edge), so this samples
 * candidate points inside the rectangle instead of casting rays from the hero.
 *
 *  - Up to 16 candidates are sampled (two `random()` values each: x, then y). The first one
 *    at least `minDistance` from the hero wins.
 *  - If none qualifies, the last candidate is returned, even if it is closer than `minDistance`.
 *  - If the inset rectangle is empty, the un-inset view (intersected with the world clamp) is
 *    used. If that is empty too, the hero position clamped to the world is returned.
 */
export const pickAutoBlinkTarget = (input: PickAutoBlinkTargetInput): Point2 => {
  const { view, margin, worldClamp, hero, minDistance, random } = input

  let allowed = intersectWithClamp(view, margin, worldClamp)
  if (isEmpty(allowed)) allowed = intersectWithClamp(view, 0, worldClamp)
  if (isEmpty(allowed)) {
    return { x: clampToWorld(hero.x, worldClamp), y: clampToWorld(hero.y, worldClamp) }
  }

  const width = allowed.right - allowed.left
  const height = allowed.bottom - allowed.top
  const minDistanceSq = minDistance * minDistance

  // Initial values satisfy the compiler only; the loop runs at least once and overwrites them.
  let candidateX = allowed.left
  let candidateY = allowed.top
  for (let attempt = 0; attempt < MAX_CANDIDATES; attempt++) {
    candidateX = allowed.left + random() * width
    candidateY = allowed.top + random() * height
    const dx = candidateX - hero.x
    const dy = candidateY - hero.y
    if (dx * dx + dy * dy >= minDistanceSq) break
  }
  return { x: candidateX, y: candidateY }
}
