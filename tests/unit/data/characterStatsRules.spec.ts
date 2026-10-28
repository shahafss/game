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
import { ITEM_CATALOG, getItemClassHero } from "@/data/items.catalog"
import { BASE_CHARACTER_STATS, STAT_KEYS, applyStatBlock } from "@/types/character"
import { computePassiveBonus } from "@/data/passiveSkills.rules"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Item, ItemOption, Rarity } from "@/types/item"
import { CLASS_SET_SLOTS } from "@/data/classSet.rules"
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
      heroId: DEFAULT_HERO_ID,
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
      heroId: DEFAULT_HERO_ID,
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
        // Feature 009: the catalog's first weapon, helmet, gloves and boots are the Warrior's
        // class and its first armor (dex_vest) is leather, the Archer's class, so the Warrior wears
        // 4 own-class pieces (+20%).
        ...gear.map((item) =>
          scaleItemStats(
            item,
            CLASS_SET_SLOTS.includes(item.slot) && getItemClassHero(item.baseId) === DEFAULT_HERO_ID
              ? 0.2
              : 0
          )
        ),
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
      const context = { heroId, inventory: [helmet], heroBaseStats: hero?.baseStats }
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

// Feature 009 T004 (contracts/class-sets.md): own-class pieces in the set slots are raised by the
// tier of the hero's set; everything else is unchanged.
describe("class set bonus", () => {
  const round2 = (value: number): number => Math.round(value * 100) / 100
  const piece = (baseId: string, id: string = baseId, level = 0): Item =>
    createItem({ id: toItemId(id), baseId, rarity: "common", level })
  const equippedOf = (items: readonly Item[]): Partial<Record<EquipSlot, ItemId>> => {
    const equipped: Partial<Record<EquipSlot, ItemId>> = {}
    for (const item of items) equipped[item.slot] = item.id
    return equipped
  }
  const gearStats = (heroId: string, items: readonly Item[]) => {
    const hero = getHeroConfig(heroId)
    const bare = computeCharacterStats({
      heroId,
      inventory: items,
      equipped: {},
      heroBaseStats: hero?.baseStats,
    })
    const worn = computeCharacterStats({
      heroId,
      inventory: items,
      equipped: equippedOf(items),
      heroBaseStats: hero?.baseStats,
    })
    return STAT_KEYS.reduce(
      (gain, key) => ({ ...gain, [key]: worn[key] - bare[key] }),
      {} as Record<(typeof STAT_KEYS)[number], number>
    )
  }

  describe("scaleItemStats", () => {
    it("gives exactly today's numbers without a bonus", () => {
      const item = piece("dex_sword", "sword", 3)

      expect(scaleItemStats(item)).toEqual(scaleItemStats(item, 0))
      expect(scaleItemStats(item).atk).toBe(round2(12 * 1.3))
    })

    it("multiplies the level-scaled value by the bonus and rounds once", () => {
      const item = piece("dex_sword", "sword", 3)

      const scaled = scaleItemStats(item, 0.1)

      expect(scaled.atk).toBe(round2(12 * (1 + 0.1 * 3) * 1.1))
      expect(scaled.attackSpeed).toBe(round2(0.25 * (1 + 0.1 * 3) * 1.1))
    })
  })

  describe("computeCharacterStats", () => {
    it("raises a Warrior's plate helm and sword by 10% and nothing else", () => {
      const sword = piece("dex_sword")
      const helm = piece("plate_helm")
      const robe = piece("cloth_robe")
      const amulet =
        Object.keys(ITEM_CATALOG).find((key) => ITEM_CATALOG[key].slot === "amulet") ?? ""
      const charm = piece(amulet)

      const gain = gearStats("warrior", [sword, helm])
      expect(gain.hp).toBeCloseTo(33, 6)
      expect(gain.atk).toBeCloseTo(13.2, 6)
      expect(gain.def).toBeCloseTo(2.2, 6)
      expect(gain.attackSpeed).toBeCloseTo(0.28, 6) // round2(0.25 * 1.1)

      const withRobe = gearStats("warrior", [sword, helm, robe])
      expect(withRobe.hp).toBeCloseTo(33 + 20, 6)
      expect(withRobe.critChance).toBeCloseTo(0.08, 6)

      const withCharm = gearStats("warrior", [sword, helm, charm])
      const charmOnly = gearStats("warrior", [charm])
      for (const key of STAT_KEYS) {
        expect(withCharm[key] - gain[key], key).toBeCloseTo(charmOnly[key], 6)
      }
    })

    it("raises the five-piece plate set by 30% per piece", () => {
      const set = [
        "dex_sword",
        "plate_cuirass",
        "plate_helm",
        "plate_gauntlets",
        "plate_greaves",
      ].map((baseId) => piece(baseId))

      const gain = gearStats("warrior", set)

      for (const key of STAT_KEYS) {
        const expected = set.reduce(
          (sum, item) => sum + round2((item.baseStats[key] ?? 0) * 1.3),
          0
        )
        expect(gain[key], key).toBeCloseTo(expected, 6)
      }
      expect(gain.hp).toBeCloseTo(
        round2(50 * 1.3) + round2(30 * 1.3) + round2(10 * 1.3) + round2(20 * 1.3),
        6
      )
    })

    it("gives the Mage exactly the items' normal stats for the same five plate pieces", () => {
      const set = [
        "dex_sword",
        "plate_cuirass",
        "plate_helm",
        "plate_gauntlets",
        "plate_greaves",
      ].map((baseId) => piece(baseId))

      const gain = gearStats("mage", set)

      for (const key of STAT_KEYS) {
        const plain = set.reduce((sum, item) => sum + (scaleItemStats(item)[key] ?? 0), 0)
        expect(gain[key], key).toBeCloseTo(plain, 6)
      }
    })

    it("gives today's numbers with one own-class piece", () => {
      const helm = piece("plate_helm")

      const gain = gearStats("warrior", [helm])

      expect(gain.hp).toBeCloseTo(30, 6)
      expect(gain.def).toBeCloseTo(2, 6)
    })
  })
})

// Feature 011 T008 (research R3, SC-003): item options are applied last, after base, hero, level,
// gear with the class set and the passive tree. A stat an option changed is rounded to 2 decimals;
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
      heroId: "warrior",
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
      heroId: "warrior",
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
        heroId: "mage",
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
  // wears no own-class piece here, so the sum below needs no set bonus.
  it("gives a hero without options exactly the numbers it got before options existed", () => {
    const items = [
      createItem({ id: toItemId("g-sword"), baseId: "dex_sword", rarity: "rare", level: 3 }),
      createItem({ id: toItemId("g-helm"), baseId: "plate_helm", rarity: "epic", level: 7 }),
    ]
    const mage = getHeroConfig("mage")
    const levelBonus = heroLevelBonusFromXp("mage", 2_500)
    const skillTree = { vitality: 4 }

    const stats = computeCharacterStats({
      heroId: "mage",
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
        ...items.map((item) => scaleItemStats(item, 0)),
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
        heroId: "warrior",
        inventory: [],
        equipped: {},
        heroBaseStats: hero?.baseStats,
        skillTree,
      })
    expect(stats({ vitality: 4, toughness: 5 }).hp - stats().hp).toBe(60)
  })
})
