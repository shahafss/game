import { describe, expect, it } from "vitest"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createRng } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Rarity } from "@/types/item"
// The rules moved from src/game/systems/LootSystem.ts (feature 007 T008). These expectations were
// written against the old code (Math.random driven by a fixed sequence). Feature 008 grew the
// catalog from 6 to 21 bases, so the base a given draw picks changed (floor(draw * 21) instead of
// floor(draw * 6)); only the expected base ids were updated, with the same draws and the same
// draw counts (Constitution III). Nothing in the rules or the assertions on gold, diamonds,
// rarity and draws consumed was weakened.
import {
  GEAR_DROP_CHANCE_ELITE,
  GEAR_DROP_CHANCE_REGULAR,
  goldForKill,
  rollChestLoot,
  rollGearDrop,
} from "@/data/loot.rules"

// Balance lock (SC-006): the exact numbers a fixed random sequence produced before the rules moved.
// Each test also checks how many draws the rule consumed, because the draw order is part of the
// rule: the client and the server must agree on which draw decides what.

interface Sequence extends Rng {
  consumed: () => number
}

const sequence = (values: number[]): Sequence => {
  let index = 0
  const rng = () => {
    if (index >= values.length) throw new Error("random sequence exhausted")
    return values[index++]
  }
  return Object.assign(rng, { consumed: () => index })
}

interface ChestRolls {
  items: { baseId: string; rarity: Rarity }[]
  gold: number
  diamonds: number
}

const rollChest = (wave: number, isBoss: boolean, rng: Rng): ChestRolls =>
  rollChestLoot(wave, isBoss, rng)

// Catalog order decides which base a draw picks: floor(draw * 21) (feature 008; it was * 6 before).
const BASE_IDS = Object.keys(ITEM_CATALOG)
const SWORD = "dex_sword" // draw 0.0 -> index 0
const DEX_AMULET = "dex_amulet" // draw 0.2 -> index 4
const PLATE_CUIRASS = "plate_cuirass" // draw 0.3 -> index 6
const CLOTH_HOOD = "cloth_hood" // draw 0.5 -> index 10
const PLATE_GREAVES = "plate_greaves" // draw 0.7 -> index 14
const FURY_AMULET = "fury_amulet" // draw 0.9 -> index 18
const REACH_RING = "reach_ring" // draw 0.99 -> index 20

describe("catalog assumptions of these tests", () => {
  it("has the 21 bases in this order", () => {
    expect(BASE_IDS).toEqual([
      "dex_sword",
      "dex_bow",
      "dex_staff",
      "dex_vest",
      "dex_amulet",
      "dex_ring",
      "plate_cuirass",
      "cloth_robe",
      "plate_helm",
      "leather_cap",
      "cloth_hood",
      "plate_gauntlets",
      "leather_gloves",
      "cloth_wraps",
      "plate_greaves",
      "leather_boots",
      "cloth_sandals",
      "vitality_amulet",
      "fury_amulet",
      "might_ring",
      "reach_ring",
    ])
  })
})

describe("rollChestLoot — boss chest", () => {
  it("rolls 3 items when the count draw is below 0.5, with the wave's gold and diamonds", () => {
    // wave 10: rarity weights 37/29/18/10/4 (total 98); gold 20 + 80 + 0.5 * 20 = 110, times 3
    const rng = sequence([0.4, 0.0, 0.0, 0.5, 0.5, 0.99, 0.99, 0.5, 0.5])

    const rewards = rollChest(10, true, rng)

    expect(rewards).toEqual({
      items: [
        { baseId: SWORD, rarity: "common" },
        { baseId: CLOTH_HOOD, rarity: "uncommon" },
        { baseId: REACH_RING, rarity: "legendary" },
      ],
      gold: 330,
      diamonds: 6, // floor(10 * 0.5 + 0.5 * 3) = 6
    })
    expect(rng.consumed()).toBe(9)
  })

  it("rolls 2 items when the count draw is 0.5 or more", () => {
    const rng = sequence([0.5, 0.2, 0.1, 0.9, 0.1, 0.0, 0.0])

    const rewards = rollChest(10, true, rng)

    expect(rewards.items).toEqual([
      { baseId: DEX_AMULET, rarity: "common" },
      { baseId: FURY_AMULET, rarity: "common" },
    ])
    expect(rng.consumed()).toBe(7)
  })

  it("gives at least 1 diamond at wave 1", () => {
    const rewards = rollChest(1, true, sequence([0.9, 0, 0, 0, 0, 0, 0]))
    expect(rewards.diamonds).toBe(1) // floor(0.5 + 0) = 0, raised to 1
    expect(rewards.gold).toBe(84) // round((20 + 8 + 0) * 3)
  })

  it("grows diamonds with the wave", () => {
    const rewards = rollChest(20, true, sequence([0.9, 0, 0, 0, 0, 0.5, 0.99]))
    expect(rewards.diamonds).toBe(12) // floor(10 + 0.99 * 3)
    expect(rewards.gold).toBe(570) // round((20 + 160 + 10) * 3)
  })

  it("rounds gold after the boss multiplier", () => {
    const rewards = rollChest(3, true, sequence([0.9, 0, 0, 0, 0, 0.3, 0]))
    expect(rewards.gold).toBe(150) // round((20 + 24 + 6) * 3)
  })
})

describe("rollChestLoot — rarity by wave", () => {
  // The probe sequence: boss count 0.9 (2 items), then base, rarity for the first item.
  const firstItemRarity = (wave: number, rarityDraw: number): Rarity =>
    rollChest(wave, true, sequence([0.9, 0, rarityDraw, 0, 0, 0, 0])).items[0].rarity

  it.each<[number, number, Rarity]>([
    // wave 1 (shift 0): weights 55/25/12/6/2, total 100
    [1, 0.1, "common"],
    [1, 0.6, "uncommon"],
    [1, 0.85, "rare"],
    [1, 0.95, "epic"],
    [1, 0.99, "legendary"],
    // waves 4 and 5 straddle the first shift: the same draw changes rarity
    [4, 0.5, "common"],
    [5, 0.5, "uncommon"],
    // wave 25 (shift 5): weights 10/35/27/16/7, total 95
    [25, 0.05, "common"],
    [25, 0.2, "uncommon"],
    [25, 0.5, "rare"],
    [25, 0.8, "epic"],
    [25, 0.95, "legendary"],
    // the shift stops growing at 5: wave 60 rolls like wave 25
    [60, 0.5, "rare"],
    [60, 0.95, "legendary"],
  ])("wave %i, rarity draw %f gives %s", (wave, rarityDraw, expected) => {
    expect(firstItemRarity(wave, rarityDraw)).toBe(expected)
  })
})

describe("rollChestLoot — normal chest", () => {
  it("rolls 1 item when the count draw is below 0.6, 2 otherwise", () => {
    const one = sequence([0.59, 0.3, 0.1, 0.5, 0.9])
    const two = sequence([0.6, 0.3, 0.1, 0.7, 0.1, 0.5, 0.9])

    expect(rollChest(1, false, one).items).toEqual([{ baseId: PLATE_CUIRASS, rarity: "common" }])
    expect(one.consumed()).toBe(5)
    expect(rollChest(1, false, two).items).toEqual([
      { baseId: PLATE_CUIRASS, rarity: "common" },
      { baseId: PLATE_GREAVES, rarity: "common" },
    ])
    expect(two.consumed()).toBe(7)
  })

  it("has no gold multiplier", () => {
    expect(rollChest(5, false, sequence([0.9, 0, 0, 0, 0, 0.5, 0.9])).gold).toBe(70) // 20 + 40 + 10
  })

  it("gives 1 diamond below a 0.35 draw and none at or above it", () => {
    expect(rollChest(1, false, sequence([0.9, 0, 0, 0, 0, 0, 0.34])).diamonds).toBe(1)
    expect(rollChest(1, false, sequence([0.9, 0, 0, 0, 0, 0, 0.35])).diamonds).toBe(0)
  })
})

describe("goldForKill", () => {
  it.each<[number, number, number]>([
    [1, 1, 1],
    [1, 10, 2], // 1.08^9 = 1.999
    [4, 5, 5], // 4 * 1.08^4 = 5.44
    [20, 10, 40], // 20 * 1.999
    [200, 30, 1863], // 200 * 1.08^29 = 1863.4
  ])("goldValue %i at wave %i gives %i", (goldValue, wave, expected) => {
    expect(goldForKill(goldValue, wave)).toBe(expected)
  })
})

describe("rollGearDrop", () => {
  // Draw order: elite rarity first, then the base. A regular drop draws the base only.
  it("rolls a common drop for a regular enemy from one draw", () => {
    const rng = sequence([0.5])

    expect(rollGearDrop(rng, false)).toEqual({ baseId: CLOTH_HOOD, rarity: "common" })
    expect(rng.consumed()).toBe(1)
  })

  it("rolls uncommon for an elite below a 0.6 rarity draw and rare from 0.6", () => {
    const uncommon = sequence([0.59, 0.99])
    const rare = sequence([0.6, 0.0])

    expect(rollGearDrop(uncommon, true)).toEqual({ baseId: REACH_RING, rarity: "uncommon" })
    expect(uncommon.consumed()).toBe(2)
    expect(rollGearDrop(rare, true)).toEqual({ baseId: SWORD, rarity: "rare" })
  })

  it("can pick every base in the catalog", () => {
    const picked = BASE_IDS.map(
      (_, index) => rollGearDrop(sequence([(index + 0.5) / BASE_IDS.length]), false).baseId
    )
    expect(picked).toEqual(BASE_IDS)
  })

  // SC-003: each of the seven slots gets about 1/7 of the gear drops.
  it("drops every slot about one seventh of the time over 20,000 seeded rolls", () => {
    const rolls = 20_000
    const rng = createRng("0123456789abcdef0123456789abcdef").next
    const slotCounts = new Map<EquipSlot, number>()
    for (let roll = 0; roll < rolls; roll++) {
      const slot = ITEM_CATALOG[rollGearDrop(rng, false).baseId].slot
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1)
    }

    for (const slot of EQUIP_SLOTS) {
      const share = (slotCounts.get(slot) ?? 0) / rolls
      expect(Math.abs(share - 1 / 7), slot).toBeLessThanOrEqual(0.01)
    }
  })

  it("is deterministic for the same sequence", () => {
    expect(rollGearDrop(sequence([0.7, 0.2]), true)).toEqual(
      rollGearDrop(sequence([0.7, 0.2]), true)
    )
  })
})

describe("gear drop chances", () => {
  it("keeps today's values", () => {
    expect(GEAR_DROP_CHANCE_REGULAR).toBe(0.01)
    expect(GEAR_DROP_CHANCE_ELITE).toBe(0.05)
  })
})
