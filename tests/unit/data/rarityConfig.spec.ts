import { describe, expect, it } from "vitest"
import { scaleItemStats } from "@/data/characterStats.rules"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { RARITY_CONFIG } from "@/data/rarity.config"
import { toItemId } from "@/types/ids"
import { RARITIES } from "@/types/item"
import { STAT_KEYS } from "@/types/character"

// Feature 013 T008 (research R3; FR-021): a tier's gear at +15 beats the next tier's at +8.
const MAX_LEVEL = 15
const NEXT_TIER_LEVEL = 8
const LEVEL_STEP = 0.1

describe("rarity stat multipliers (feature 013, FR-021)", () => {
  it("has legendary at 2.85 and the other tiers unchanged", () => {
    expect(RARITY_CONFIG.legendary.statMultiplier).toBe(2.85)
    expect(RARITY_CONFIG.common.statMultiplier).toBe(1.0)
    expect(RARITY_CONFIG.uncommon.statMultiplier).toBe(1.25)
    expect(RARITY_CONFIG.rare.statMultiplier).toBe(1.6)
    expect(RARITY_CONFIG.epic.statMultiplier).toBe(2.1)
  })

  it("lets tier T at +15 beat tier T+1 at +8 for every neighbouring pair", () => {
    for (let index = 0; index < RARITIES.length - 1; index++) {
      const tier = RARITY_CONFIG[RARITIES[index]].statMultiplier
      const next = RARITY_CONFIG[RARITIES[index + 1]].statMultiplier
      const atMax = tier * (1 + MAX_LEVEL * LEVEL_STEP)
      const nextAtEight = next * (1 + NEXT_TIER_LEVEL * LEVEL_STEP)
      expect(atMax, `${RARITIES[index]} -> ${RARITIES[index + 1]}`).toBeGreaterThan(nextAtEight)
    }
  })

  it("holds for every catalog base and stat after the 0.01 rounding (ties allowed)", () => {
    for (const baseId of Object.keys(ITEM_CATALOG)) {
      for (let index = 0; index < RARITIES.length - 1; index++) {
        const better = scaleItemStats(
          createItem({ id: toItemId("a"), baseId, rarity: RARITIES[index], level: MAX_LEVEL })
        )
        const nextTier = scaleItemStats(
          createItem({
            id: toItemId("b"),
            baseId,
            rarity: RARITIES[index + 1],
            level: NEXT_TIER_LEVEL,
          })
        )
        for (const key of STAT_KEYS) {
          expect(better[key] ?? 0, `${baseId} ${key} ${RARITIES[index]}`).toBeGreaterThanOrEqual(
            nextTier[key] ?? 0
          )
        }
      }
    }
  })
})
