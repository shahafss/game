// Click picking for ground drops (feature 025, FR-019; research R11). Pure: no Phaser import.

/** The part of a ground drop the picker reads; `GearDrop` satisfies it structurally. */
export interface PickableDrop {
  readonly alive: boolean
  readonly state: "spilling" | "grounded" | "pulled" | "victoryPulled" | "collected"
  /** False for a drop with neither an item nor a material: it has nothing to name. */
  readonly hasArt: boolean
  readonly sprite: { readonly x: number; readonly y: number; readonly visible: boolean }
}

/**
 * The drop whose centre is nearest (x, y) within `radius`, or null. On equal distances the later
 * drop wins (it is drawn on top). Flying (`spilling`), `collected`, hidden (culled), dead and
 * art-less drops are never picked. Allocation-free: it only reads the array it is given.
 */
export const pickGroundDrop = <T extends PickableDrop>(
  drops: readonly T[],
  x: number,
  y: number,
  radius: number
): T | null => {
  const radiusSq = radius * radius
  let best: T | null = null
  let bestDistanceSq = Infinity
  for (let i = 0; i < drops.length; i++) {
    const drop = drops[i]
    if (!drop.alive || !drop.hasArt || !drop.sprite.visible) continue
    if (drop.state === "spilling" || drop.state === "collected") continue
    const dx = drop.sprite.x - x
    const dy = drop.sprite.y - y
    const distanceSq = dx * dx + dy * dy
    if (distanceSq > radiusSq) continue
    // `<=`: on a tie the later drop (drawn on top) replaces the earlier one.
    if (distanceSq <= bestDistanceSq) {
      best = drop
      bestDistanceSq = distanceSq
    }
  }
  return best
}
