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
import { computePassiveBonus } from "@/data/passiveSkills.rules"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Item, ItemOption, Rarity } from "@/types/item"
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

  // Guarding (feature 010 T005, SC-006): the scale per level is unchanged, so +15 is 2.5x.
  it("scales an item at +15 by 2.5x", () => {
    const base = createItem({
      id: toItemId("item-base"),
      baseId: weaponBaseId ?? "",
      rarity: "common",
      level: 0,
    })
    const maxed = createItem({
      id: toItemId("item-max"),
      baseId: weaponBaseId ?? "",
      rarity: "common",
      level: 15,
    })

    expect(LEVEL_SCALE_PER_LEVEL).toBe(0.1)
    expect(scaleItemStats(maxed).atk).toBeCloseTo((base.baseStats.atk ?? 0) * 2.5, 2)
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
      applyStatBlock(
        BASE_CHARACTER_STATS,
        hero?.baseStats ?? {},
        levelBonus,
        scaleItemStats(item),
        {}
      )
    )
  })

  // feature 014: the tree holds ranks, not booleans.
  // Guarding (feature 008, T009, SC-002): the computation loops over EQUIP_SLOTS, so the new
  // slots count at once.
  it("counts all seven slots: base + hero + level + scaled gear + passive stats", () => {
    const hero = getHeroConfig(DEFAULT_HERO_ID)
    const levelBonus = heroLevelBonusFromXp(DEFAULT_HERO_ID, 2_500)
    const skillTree = { vitality: 4, toughness: 2 }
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
        // Feature 031: no set bonus, so every worn piece counts at its plain scaled stats.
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

// Feature 031 (reason: feature 031 removes the class set bonus): worn pieces always count at their
// plain scaled stats, whatever the hero and however many own-class pieces it wears (US4 AS1, AS2).
describe("no set bonus (feature 031)", () => {
  const piece = (baseId: string, id: string = baseId, level = 0): Item =>
    createItem({ id: toItemId(id), baseId, rarity: "common", level })
  const equippedOf = (items: readonly Item[]): Partial<Record<EquipSlot, ItemId>> => {
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    for (const item of items) equipped[item.slot] = item.id
    return equipped
  }
  const levelBonus = heroLevelBonusFromXp(DEFAULT_HERO_ID, 2_500)
  const skillTree = { vitality: 4 }

  // Own-class pieces in the order weapon, armor, helmet, gloves, boots.
  const OWN_CLASS_PIECES: Record<string, readonly string[]> = {
    warrior: ["dex_sword", "plate_cuirass", "plate_helm", "plate_gauntlets", "plate_greaves"],
    mage: ["dex_staff", "cloth_robe", "cloth_hood", "cloth_wraps", "cloth_sandals"],
    archer: ["dex_bow", "dex_vest", "leather_cap", "leather_gloves", "leather_boots"],
  }

  const expectedStats = (heroId: string, items: readonly Item[]) => {
    const hero = getHeroConfig(heroId)
    return applyStatBlock(
      BASE_CHARACTER_STATS,
      hero?.baseStats ?? {},
      levelBonus,
      ...items.map((item) => scaleItemStats(item)),
      computePassiveBonus(skillTree)
    )
  }

  describe("scaleItemStats", () => {
    it("scales by the item's level only", () => {
      const item = piece("dex_sword", "sword", 3)

      expect(scaleItemStats(item).atk).toBe(Math.round(12 * 1.3 * 100) / 100)
      expect(scaleItemStats.length).toBe(1)
    })
  })

  describe("computeCharacterStats", () => {
    for (const heroId of Object.keys(OWN_CLASS_PIECES)) {
      for (const count of [0, 2, 4, 5]) {
        it(`sums ${count} worn own-class pieces of the ${heroId} plainly`, () => {
          const items = OWN_CLASS_PIECES[heroId].slice(0, count).map((baseId) => piece(baseId))
          const stats = computeCharacterStats({
            inventory: items,
            equipped: equippedOf(items),
            heroBaseStats: getHeroConfig(heroId)?.baseStats,
            heroLevelBonus: levelBonus,
            skillTree,
          })

          expect(stats).toEqual(expectedStats(heroId, items))
        })
      }
    }

    it("sums a mixed legacy loadout plainly (a Warrior wearing a cloth robe)", () => {
      const items = [
        piece("dex_sword"),
        piece("plate_helm"),
        piece("plate_gauntlets"),
        piece("plate_greaves"),
        piece("cloth_robe"),
      ]
      const stats = computeCharacterStats({
        inventory: items,
        equipped: equippedOf(items),
        heroBaseStats: getHeroConfig("warrior")?.baseStats,
        heroLevelBonus: levelBonus,
        skillTree,
      })

      expect(stats).toEqual(expectedStats("warrior", items))
    })
  })
})

// Feature 011 T008 (research R3, SC-003): item options are applied last, after base, hero, level,
// gear and the passive tree. A stat an option changed is rounded to 2 decimals;
// every other stat stays exactly as it was.
describe("item options in the stats", () => {
  const round2 = (value: number): number => Math.round(value * 100) / 100
  const withOptions = (baseId: string, id: string, options: ItemOption[], level = 0): Item => ({
    ...createItem({ id: toItemId(id), baseId, rarity: "common", level }),
    options,
  })
  const plain = (item: Item): Item => {
    const { options: _options, ...rest } = item
    return rest
  }
  const equippedOf = (items: readonly Item[]): Partial<Record<EquipSlot, ItemId>> => {
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    for (const item of items) equipped[item.slot] = item.id
    return equipped
  }
  const hero = getHeroConfig("warrior")
  const statsOf = (items: readonly Item[], extra: { ignoreItemOptions?: boolean } = {}) =>
    computeCharacterStats({
      inventory: items,
      equipped: equippedOf(items),
      heroBaseStats: hero?.baseStats,
      heroLevelBonus: heroLevelBonusFromXp("warrior", 2_500),
      skillTree: { vitality: 4 },
      ...extra,
    })

  const sword = withOptions("dex_sword", "opt-sword", [{ kind: "atkPct", value: 10 }], 4)
  const gloves = withOptions("plate_gauntlets", "opt-gloves", [{ kind: "critChance", value: 3 }])

  it("multiplies the total attack by the percent and adds crit points as a fraction", () => {
    const withoutOptions = statsOf([plain(sword), plain(gloves)])

    const stats = statsOf([sword, gloves])

    expect(stats.atk).toBe(round2(withoutOptions.atk * 1.1))
    expect(stats.critChance).toBeCloseTo(withoutOptions.critChance + 0.03, 6)
  })

  it("leaves every stat no option touched exactly as it was", () => {
    const withoutOptions = statsOf([plain(sword), plain(gloves)])

    const stats = statsOf([sword, gloves])

    for (const key of STAT_KEYS) {
      if (key === "atk" || key === "critChance") continue
      expect(stats[key], key).toBe(withoutOptions[key])
    }
  })

  it("applies the options after the passive tree", () => {
    const hpOption = withOptions("plate_helm", "opt-helm", [{ kind: "hpPct", value: 10 }])
    const withTree = statsOf([hpOption])
    const noTree = computeCharacterStats({
      inventory: [hpOption],
      equipped: equippedOf([hpOption]),
      heroBaseStats: hero?.baseStats,
      heroLevelBonus: heroLevelBonusFromXp("warrior", 2_500),
    })
    const treeBonus = computePassiveBonus({ vitality: 4 })

    expect(treeBonus.hp ?? 0).toBeGreaterThan(0)
    expect(withTree.hp).toBe(round2(statsOf([plain(hpOption)]).hp * 1.1))
    expect(withTree.hp - noTree.hp).toBeGreaterThan(treeBonus.hp ?? 0)
  })

  it("gives today's numbers with ignoreItemOptions", () => {
    const withoutOptions = statsOf([plain(sword), plain(gloves)])

    expect(statsOf([sword, gloves], { ignoreItemOptions: true })).toEqual(withoutOptions)
  })

  it("counts the options on any equipped item, whatever its class, but not on unequipped ones", () => {
    const foreign = withOptions("plate_helm", "opt-other", [{ kind: "hpPct", value: 10 }])
    const mageHp = (items: readonly Item[], equipped: Partial<Record<EquipSlot, ItemId>>) =>
      computeCharacterStats({
        inventory: items,
        equipped,
        heroBaseStats: getHeroConfig("mage")?.baseStats,
      }).hp

    const worn = mageHp([foreign], { helmet: foreign.id })
    const wornPlain = mageHp([plain(foreign)], { helmet: foreign.id })
    const unworn = mageHp([foreign], {})

    expect(worn).toBe(round2(wornPlain * 1.1))
    expect(unworn).toBe(mageHp([plain(foreign)], {}))
  })

  // Guarding (SC-003): a hero without options gets exactly today's numbers, unrounded. The Mage
  // wears no own-class piece here.
  it("gives a hero without options exactly the numbers it got before options existed", () => {
    const items = [
      createItem({ id: toItemId("g-sword"), baseId: "dex_sword", rarity: "rare", level: 3 }),
      createItem({ id: toItemId("g-helm"), baseId: "plate_helm", rarity: "epic", level: 7 }),
    ]
    const mage = getHeroConfig("mage")
    const levelBonus = heroLevelBonusFromXp("mage", 2_500)
    const skillTree = { vitality: 4 }

    const stats = computeCharacterStats({
      inventory: items,
      equipped: equippedOf(items),
      heroBaseStats: mage?.baseStats,
      heroLevelBonus: levelBonus,
      skillTree,
    })

    expect(stats).toEqual(
      applyStatBlock(
        BASE_CHARACTER_STATS,
        mage?.baseStats ?? {},
        levelBonus,
        ...items.map((item) => scaleItemStats(item)),
        computePassiveBonus(skillTree)
      )
    )
  })
})

// feature 014: the passive part of computeCharacterStats reads ranks.
describe("computeCharacterStats passive ranks", () => {
  it("adds effectPerRank x rank (Vitality 4 + Toughness 5 = +60 HP)", () => {
    const hero = getHeroConfig("warrior")
    const stats = (skillTree?: Record<string, number>) =>
      computeCharacterStats({
        inventory: [],
        equipped: {},
        heroBaseStats: hero?.baseStats,
        skillTree,
      })
    expect(stats({ vitality: 4, toughness: 5 }).hp - stats().hp).toBe(60)
  })
})
