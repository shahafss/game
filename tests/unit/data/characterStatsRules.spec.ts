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
import { BASE_CHARACTER_STATS, STAT_KEYS, applyStatBlock } from "@/types/character"
import { computePassiveBonus } from "@/data/passiveSkills.config"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Rarity } from "@/types/item"
import { toItemId } from "@/types/ids"
import type { ItemId } from "@/types/ids"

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

  // Guarding (feature 008, T009, SC-002): the computation loops over EQUIP_SLOTS, so the new
  // slots count at once.
  it("counts all seven slots: base + hero + level + scaled gear + passive stats", () => {
    const hero = getHeroConfig(DEFAULT_HERO_ID)
    const levelBonus = heroLevelBonusFromXp(DEFAULT_HERO_ID, 2_500)
    const skillTree = { vitality_1: true, iron_body: true }
    const rarities: readonly Rarity[] = ["common", "uncommon", "rare", "epic", "legendary"]
    const gear = EQUIP_SLOTS.map((slot, index) => {
      const baseId = Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === slot)
      return createItem({
        id: toItemId(`gear-${slot}`),
        baseId: baseId ?? "",
        rarity: rarities[index % rarities.length],
        level: index * 2,
      })
    })
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    for (const item of gear) equipped[item.slot] = item.id

    const stats = computeCharacterStats({
      inventory: gear,
      equipped,
      heroBaseStats: hero?.baseStats,
      heroLevelBonus: levelBonus,
      skillTree,
    })

    expect(gear).toHaveLength(7)
    expect(stats).toEqual(
      applyStatBlock(
        BASE_CHARACTER_STATS,
        hero?.baseStats ?? {},
        levelBonus,
        ...gear.map((item) => scaleItemStats(item)),
        computePassiveBonus(skillTree)
      )
    )
  })

  // Guarding (feature 008, T016, FR-014): the theme only labels the item; it does not depend on the
  // hero, so the same cloth helmet gives every hero the same gear contribution.
  it("gives the Warrior and the Mage the same gear contribution from one cloth helmet", () => {
    const helmet = createItem({
      id: toItemId("cloth-helm"),
      baseId: "cloth_hood",
      rarity: "rare",
      level: 3,
    })
    const gearContribution = (heroId: string) => {
      const hero = getHeroConfig(heroId)
      const context = { inventory: [helmet], heroBaseStats: hero?.baseStats }
      const bare = computeCharacterStats({ ...context, equipped: {} })
      const worn = computeCharacterStats({ ...context, equipped: { helmet: helmet.id } })
      return STAT_KEYS.map((key) => worn[key] - bare[key])
    }

    const warriorGain = gearContribution("warrior")
    const mageGain = gearContribution("mage")

    expect(warriorGain.some((gain) => gain !== 0)).toBe(true)
    mageGain.forEach((gain, index) => expect(gain).toBeCloseTo(warriorGain[index], 6))
  })
})
