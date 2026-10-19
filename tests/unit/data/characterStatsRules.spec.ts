import { describe, it, expect } from "vitest"
import {
  LEVEL_SCALE_PER_LEVEL,
  computeCharacterStats,
  scaleItemStats,
} from "@/data/characterStats.rules"
import {
  LEVEL_SCALE_PER_LEVEL as composableLevelScale,
  computeCharacterStats as composableCompute,
  scaleItemStats as composableScale,
} from "@/composables/useCharacterStats"
import { createItem } from "@/data/itemFactory"
import { DEFAULT_HERO_ID, getHeroConfig, heroLevelBonusFromXp } from "@/data/heroes.config"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { BASE_CHARACTER_STATS, applyStatBlock } from "@/types/character"
import { toItemId } from "@/types/ids"

// Feature 007 T029 (research R2): the stats of a hero's loadout are a rule the server needs for
// `StartRunResponse.loadout`, so the computation lives in src/data and the composable re-exports it.

const weaponBaseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "weapon")

describe("characterStats.rules", () => {
  it("is the same code the composable exports", () => {
    expect(composableCompute).toBe(computeCharacterStats)
    expect(composableScale).toBe(scaleItemStats)
    expect(composableLevelScale).toBe(LEVEL_SCALE_PER_LEVEL)
  })

  it("scales an item's stats by 10% per level", () => {
    const item = createItem({
      id: toItemId("item-a"),
      baseId: weaponBaseId ?? "",
      rarity: "common",
      level: 5,
    })

    const scaled = scaleItemStats(item)

    expect(scaled.atk).toBeCloseTo((item.baseStats.atk ?? 0) * 1.5, 2)
  })

  it("adds the hero's base stats, its level bonus and the equipped gear to the base stats", () => {
    const hero = getHeroConfig(DEFAULT_HERO_ID)
    const item = createItem({
      id: toItemId("item-a"),
      baseId: weaponBaseId ?? "",
      rarity: "rare",
      level: 2,
    })
    const levelBonus = heroLevelBonusFromXp(DEFAULT_HERO_ID, 2_500)

    const stats = computeCharacterStats({
      inventory: [item],
      equipped: { weapon: item.id },
      heroBaseStats: hero?.baseStats,
      heroLevelBonus: levelBonus,
    })

    expect(stats).toEqual(
      applyStatBlock(BASE_CHARACTER_STATS, hero?.baseStats ?? {}, levelBonus, scaleItemStats(item), {})
    )
  })
})
