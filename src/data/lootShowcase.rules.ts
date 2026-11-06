import type { MaterialId } from "@/types/material"
import type { Rarity } from "@/types/item"
import { RARITIES } from "@/types/item"

/** Distance of the showcase drops from the hero: clear of the base pickup radius of 80 px. */
export const LOOT_SHOWCASE_RADIUS_PX = 140

/** The base id of the gear the showcase drops at every rarity. */
export const LOOT_SHOWCASE_GEAR_BASE_ID = "plate_helm"

const SHOWCASE_MATERIALS: readonly MaterialId[] = [
  "enhancement_stone",
  "purity_stone",
  "scroll_low",
  "scroll_medium",
  "scroll_high",
  "scroll_highest",
]

export type LootShowcaseSlot = { dx: number; dy: number } & (
  | { kind: "gear"; rarity: Rarity }
  | { kind: "material"; material: MaterialId }
)

/**
 * Dev showcase (feature 025 T029): one gear drop at each rarity, then both stones and the four
 * scroll ranks, evenly spaced on a ring of `LOOT_SHOWCASE_RADIUS_PX` around the hero, so every look
 * of the ground art and its aura can be judged at once.
 */
export const lootShowcaseSlots = (): LootShowcaseSlot[] => {
  const entries: Array<
    { kind: "gear"; rarity: Rarity } | { kind: "material"; material: MaterialId }
  > = [
    ...RARITIES.map((rarity) => ({ kind: "gear" as const, rarity })),
    ...SHOWCASE_MATERIALS.map((material) => ({ kind: "material" as const, material })),
  ]
  return entries.map((entry, index) => {
    const angle = (index / entries.length) * Math.PI * 2
    return {
      ...entry,
      dx: Math.cos(angle) * LOOT_SHOWCASE_RADIUS_PX,
      dy: Math.sin(angle) * LOOT_SHOWCASE_RADIUS_PX,
    }
  })
}
