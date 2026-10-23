import { describe, expect, it } from "vitest"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createRng, deriveSeed } from "@/data/rng"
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
  chestMaterials,
  goldForKill,
  rollChestLoot,
  rollGearDrop,
} from "@/data/loot.rules"
import {
  materialDropChance,
  materialDropScales,
  scrollRankOdds,
  stageWaveTable,
} from "@/data/materialDrops.rules"
import type { MaterialDropScales, ScrollRank } from "@/types/material"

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
  scrollRank: ScrollRank | null
}

// Feature 012 T014 (research R10): a boss chest draws, after the diamonds, the scroll hit, the
// Enhancement Stone and the Purity Stone (three numbers at every wave; feature 012: the scroll hit
// used to be drawn from wave 20 only), then the rank only on a scroll hit. The sequences below end
// in three 0.99 draws (no scroll, no stone); their consumed counts grew with the scroll hit at
// waves below 20. No expectation on items, gold or diamonds changed.
const NO_MATERIALS = [0.99, 0.99, 0.99]

/** The scales of a normal run of the stage at full rate, as the client and the server build them. */
const scalesOf = (stageNumber: number, factor = 1): MaterialDropScales =>
  materialDropScales(
    stageNumber,
    stageWaveTable(`stage_${stageNumber}`, "normal"),
    "normal",
    factor
  )

const rollChest = (wave: number, isBoss: boolean, rng: Rng, stageNumber = 1): ChestRolls => {
  const { items, gold, diamonds, scrollRank } = rollChestLoot(
    wave,
    isBoss,
    rng,
    scalesOf(stageNumber),
    stageNumber
  )
  return { items, gold, diamonds, scrollRank }
}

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
    const rng = sequence([0.4, 0.0, 0.0, 0.5, 0.5, 0.99, 0.99, 0.5, 0.5, ...NO_MATERIALS])

    const rewards = rollChest(10, true, rng)

    expect(rewards).toEqual({
      items: [
        { baseId: SWORD, rarity: "common" },
        { baseId: CLOTH_HOOD, rarity: "uncommon" },
        { baseId: REACH_RING, rarity: "legendary" },
      ],
      gold: 330,
      diamonds: 6, // floor(10 * 0.5 + 0.5 * 3) = 6
      scrollRank: null, // 0.99 misses the scroll hit
    })
    expect(rng.consumed()).toBe(12) // feature 012: the scroll hit is drawn at wave 10 too
  })

  it("rolls 2 items when the count draw is 0.5 or more", () => {
    const rng = sequence([0.5, 0.2, 0.1, 0.9, 0.1, 0.0, 0.0, ...NO_MATERIALS])

    const rewards = rollChest(10, true, rng)

    expect(rewards.items).toEqual([
      { baseId: DEX_AMULET, rarity: "common" },
      { baseId: FURY_AMULET, rarity: "common" },
    ])
    expect(rng.consumed()).toBe(10) // feature 012: + the scroll hit
  })

  it("gives at least 1 diamond at wave 1", () => {
    const rewards = rollChest(1, true, sequence([0.9, 0, 0, 0, 0, 0, 0, ...NO_MATERIALS]))
    expect(rewards.diamonds).toBe(1) // floor(0.5 + 0) = 0, raised to 1
    expect(rewards.gold).toBe(84) // round((20 + 8 + 0) * 3)
  })

  it("grows diamonds with the wave", () => {
    // Feature 010 T008: wave 20 draws one more number (the rare scroll roll) after the diamonds,
    // so the sequence gets a last value. The gold and diamonds draws are unchanged.
    const rewards = rollChest(20, true, sequence([0.9, 0, 0, 0, 0, 0.5, 0.99, 0.9, ...NO_MATERIALS]))
    expect(rewards.diamonds).toBe(12) // floor(10 + 0.99 * 3)
    expect(rewards.gold).toBe(570) // round((20 + 160 + 10) * 3)
  })

  it("rounds gold after the boss multiplier", () => {
    const rewards = rollChest(3, true, sequence([0.9, 0, 0, 0, 0, 0.3, 0, ...NO_MATERIALS]))
    expect(rewards.gold).toBe(150) // round((20 + 24 + 6) * 3)
  })
})

describe("rollChestLoot — scrolls from the budget (feature 012 T014)", () => {
  // Boss chest with 2 items: count 0.9, then (base, rarity) x2, gold, diamonds; then the scroll hit,
  // the stone, the Purity Stone and (on a hit) the rank.
  const BEFORE_MATERIALS = [0.9, 0, 0, 0, 0, 0.5, 0.5]
  const rollWith = (
    wave: number,
    materialDraws: number[],
    stageNumber = 1,
    factor = 1
  ): { roll: ReturnType<typeof rollChestLoot>; consumed: number } => {
    const rng = sequence([...BEFORE_MATERIALS, ...materialDraws])
    const roll = rollChestLoot(wave, true, rng, scalesOf(stageNumber, factor), stageNumber)
    return { roll, consumed: rng.consumed() }
  }

  it("hits iff the first draw after the diamonds is below the boss chance, at every boss wave", () => {
    for (const wave of [10, 20, 30]) {
      const chance = materialDropChance(scalesOf(1), "scroll", "boss", wave)
      expect(chance).toBeGreaterThan(0.05)
      expect(chance).toBeLessThan(0.3)
      expect(rollWith(wave, [chance - 1e-9, 0.99, 0.99, 0.5]).roll.scrollRank).not.toBeNull()
      expect(rollWith(wave, [chance, 0.99, 0.99, 0.5]).roll.scrollRank).toBeNull()
    }
  })

  it("draws the rank last: a miss consumes 3 numbers after the diamonds, a hit 4", () => {
    for (const wave of [10, 20, 30]) {
      expect(rollWith(wave, [0.99, 0.99, 0.99]).consumed).toBe(7 + 3)
      expect(rollWith(wave, [0, 0.99, 0.99, 0.5]).consumed).toBe(7 + 4)
    }
  })

  it("gives each rank at the cumulative edges of the stage's odds (stages 1 and 5)", () => {
    for (const stageNumber of [1, 5]) {
      const odds = scrollRankOdds(stageNumber)
      const lowEdge = odds.low
      const mediumEdge = odds.low + odds.medium
      const highEdge = mediumEdge + odds.high
      const rankAt = (rankDraw: number): ScrollRank | null =>
        rollWith(10, [0, 0.99, 0.99, rankDraw], stageNumber).roll.scrollRank
      expect(rankAt(0)).toBe("low")
      expect(rankAt(lowEdge - 1e-9)).toBe("low")
      expect(rankAt(lowEdge)).toBe("medium")
      expect(rankAt(mediumEdge - 1e-9)).toBe("medium")
      expect(rankAt(mediumEdge)).toBe("high")
      expect(rankAt(highEdge - 1e-9)).toBe("high")
      expect(rankAt(highEdge)).toBe("highest")
      expect(rankAt(0.999999)).toBe("highest")
    }
  })

  it("uses the run's scales: a factor of 0.1 can miss where 1 hits, never the reverse", () => {
    const wave = 10
    const chanceAtOne = materialDropChance(scalesOf(1), "scroll", "boss", wave)
    const between = chanceAtOne / 2
    expect(rollWith(wave, [between, 0.99, 0.99, 0.5], 1, 1).roll.scrollRank).not.toBeNull()
    expect(rollWith(wave, [between, 0.99, 0.99, 0.5], 1, 0.1).roll.scrollRank).toBeNull()
    for (let draw = 0; draw < 1; draw += 0.01) {
      const atTenth = rollWith(wave, [draw, 0.99, 0.99, 0.5], 1, 0.1).roll.scrollRank
      const atOne = rollWith(wave, [draw, 0.99, 0.99, 0.5], 1, 1).roll.scrollRank
      if (atTenth !== null) expect(atOne).not.toBeNull()
    }
  })

  it("never draws a material number on a normal chest, at any wave", () => {
    for (const wave of [10, 20, 30]) {
      const rng = sequence([0.1, 0, 0, 0, 0.9])
      const roll = rollChestLoot(wave, false, rng, scalesOf(1), 1)
      expect(rng.consumed()).toBe(5)
      expect(roll.scrollRank).toBeNull()
      expect(roll.enhancementStones).toBe(0)
      expect(roll.purityStones).toBe(0)
    }
  })

  it("matches the derived chance over 20,000 seeded chests (SC-002)", () => {
    for (const [stageNumber, wave] of [
      [1, 10],
      [5, 30],
    ]) {
      let hits = 0
      for (let chest = 0; chest < 20_000; chest++) {
        const rng = createRng(
          deriveSeed("0123456789abcdef0123456789abcdef", `${wave}:${chest}`)
        ).next
        const roll = rollChestLoot(wave, true, rng, scalesOf(stageNumber), stageNumber)
        if (roll.scrollRank !== null) hits++
      }
      const chance = materialDropChance(scalesOf(stageNumber), "scroll", "boss", wave)
      expect(Math.abs(hits / 20_000 - chance)).toBeLessThan(0.02)
    }
  })
})

describe("chestMaterials (feature 012 T014)", () => {
  const roll = (
    scrollRank: ScrollRank | null,
    enhancementStones: number,
    purityStones: number
  ): Parameters<typeof chestMaterials>[0] => ({
    items: [],
    gold: 0,
    diamonds: 0,
    scrollRank,
    enhancementStones,
    purityStones,
  })

  it("maps the rank to its scroll and the stones to their ids, leaving out zeros", () => {
    expect(chestMaterials(roll("medium", 1, 1))).toEqual({
      scroll_medium: 1,
      enhancement_stone: 1,
      purity_stone: 1,
    })
    expect(chestMaterials(roll("highest", 0, 0))).toEqual({ scroll_highest: 1 })
    expect(chestMaterials(roll(null, 1, 0))).toEqual({ enhancement_stone: 1 })
    expect(chestMaterials(roll(null, 0, 0))).toEqual({})
  })
})


describe("rollChestLoot — rarity by wave", () => {
  // The probe sequence: boss count 0.9 (2 items), then base, rarity for the first item. The last
  // value is the rare scroll roll that waves 20 and later draw (feature 010 T008; unused here).
  const firstItemRarity = (wave: number, rarityDraw: number): Rarity =>
    rollChest(wave, true, sequence([0.9, 0, rarityDraw, 0, 0, 0, 0, 0.99, ...NO_MATERIALS])).items[0]
      .rarity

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

  // Feature 011 T013 (research R4): the more-gold bonus multiplies before rounding.
  it("applies the more-gold bonus before rounding", () => {
    expect(goldForKill(4, 10, 0.4)).toBe(Math.round(4 * Math.pow(1.08, 9) * 1.4))
    expect(goldForKill(4, 10, 0)).toBe(goldForKill(4, 10))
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


// Feature 010 T002 (guarding), extended by feature 011 T002 (research R7, SC-007): golden chest loot
// for seeded boss chests, captured from the code before feature 011 touched the loot rules. The
// table pins items, gold, diamonds and rare scrolls (010 added the scroll roll after the others).
// Feature 012 T014 (research R10): the `rareScrolls` column is removed on purpose, because the
// scroll hit moved to the stage budget and now has a rank (a chest's scroll is pinned by the table
// "boss chest material golden values" below); items, gold and diamonds pass unchanged.
// Adding chest stones must not change any of them for a given seed, so this table stays as it is
// (T015 gives rollChestLoot a 4th parameter, `stageNumber`; the test then passes 1 and 5 and
// expects the same pre-existing fields).
describe("boss chest golden values", () => {
  const goldenChests = [
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 5,
      items: [
        { baseId: "leather_boots", rarity: "rare" },
        { baseId: "fury_amulet", rarity: "rare" },
        { baseId: "dex_bow", rarity: "rare" },
      ],
      gold: 181,
      diamonds: 2,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 10,
      items: [
        { baseId: "leather_boots", rarity: "rare" },
        { baseId: "fury_amulet", rarity: "rare" },
        { baseId: "dex_bow", rarity: "rare" },
      ],
      gold: 301,
      diamonds: 5,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 20,
      items: [
        { baseId: "leather_boots", rarity: "epic" },
        { baseId: "fury_amulet", rarity: "epic" },
        { baseId: "dex_bow", rarity: "epic" },
      ],
      gold: 541,
      diamonds: 10,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 25,
      items: [
        { baseId: "leather_boots", rarity: "epic" },
        { baseId: "fury_amulet", rarity: "epic" },
        { baseId: "dex_bow", rarity: "epic" },
      ],
      gold: 661,
      diamonds: 12,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 30,
      items: [
        { baseId: "leather_boots", rarity: "epic" },
        { baseId: "fury_amulet", rarity: "epic" },
        { baseId: "dex_bow", rarity: "epic" },
      ],
      gold: 781,
      diamonds: 15,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 5,
      items: [
        { baseId: "reach_ring", rarity: "common" },
        { baseId: "dex_vest", rarity: "rare" },
        { baseId: "dex_ring", rarity: "rare" },
      ],
      gold: 234,
      diamonds: 4,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 10,
      items: [
        { baseId: "reach_ring", rarity: "common" },
        { baseId: "dex_vest", rarity: "rare" },
        { baseId: "dex_ring", rarity: "rare" },
      ],
      gold: 354,
      diamonds: 7,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 20,
      items: [
        { baseId: "reach_ring", rarity: "uncommon" },
        { baseId: "dex_vest", rarity: "epic" },
        { baseId: "dex_ring", rarity: "rare" },
      ],
      gold: 594,
      diamonds: 12,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 25,
      items: [
        { baseId: "reach_ring", rarity: "uncommon" },
        { baseId: "dex_vest", rarity: "epic" },
        { baseId: "dex_ring", rarity: "epic" },
      ],
      gold: 714,
      diamonds: 14,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 30,
      items: [
        { baseId: "reach_ring", rarity: "uncommon" },
        { baseId: "dex_vest", rarity: "epic" },
        { baseId: "dex_ring", rarity: "epic" },
      ],
      gold: 834,
      diamonds: 17,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 5,
      items: [
        { baseId: "leather_cap", rarity: "epic" },
        { baseId: "cloth_robe", rarity: "uncommon" },
        { baseId: "cloth_wraps", rarity: "uncommon" },
      ],
      gold: 182,
      diamonds: 3,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 10,
      items: [
        { baseId: "leather_cap", rarity: "legendary" },
        { baseId: "cloth_robe", rarity: "rare" },
        { baseId: "cloth_wraps", rarity: "uncommon" },
      ],
      gold: 302,
      diamonds: 5,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 20,
      items: [
        { baseId: "leather_cap", rarity: "legendary" },
        { baseId: "cloth_robe", rarity: "rare" },
        { baseId: "cloth_wraps", rarity: "uncommon" },
      ],
      gold: 542,
      diamonds: 10,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 25,
      items: [
        { baseId: "leather_cap", rarity: "legendary" },
        { baseId: "cloth_robe", rarity: "rare" },
        { baseId: "cloth_wraps", rarity: "rare" },
      ],
      gold: 662,
      diamonds: 13,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 30,
      items: [
        { baseId: "leather_cap", rarity: "legendary" },
        { baseId: "cloth_robe", rarity: "rare" },
        { baseId: "cloth_wraps", rarity: "rare" },
      ],
      gold: 782,
      diamonds: 15,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 5,
      items: [
        { baseId: "plate_gauntlets", rarity: "common" },
        { baseId: "dex_ring", rarity: "common" },
      ],
      gold: 203,
      diamonds: 2,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 10,
      items: [
        { baseId: "plate_gauntlets", rarity: "uncommon" },
        { baseId: "dex_ring", rarity: "common" },
      ],
      gold: 323,
      diamonds: 5,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 20,
      items: [
        { baseId: "plate_gauntlets", rarity: "uncommon" },
        { baseId: "dex_ring", rarity: "common" },
      ],
      gold: 563,
      diamonds: 10,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 25,
      items: [
        { baseId: "plate_gauntlets", rarity: "uncommon" },
        { baseId: "dex_ring", rarity: "uncommon" },
      ],
      gold: 683,
      diamonds: 12,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 30,
      items: [
        { baseId: "plate_gauntlets", rarity: "uncommon" },
        { baseId: "dex_ring", rarity: "uncommon" },
      ],
      gold: 803,
      diamonds: 15,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 5,
      items: [
        { baseId: "vitality_amulet", rarity: "common" },
        { baseId: "plate_helm", rarity: "common" },
        { baseId: "might_ring", rarity: "common" },
      ],
      gold: 186,
      diamonds: 4,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 10,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "plate_helm", rarity: "uncommon" },
        { baseId: "might_ring", rarity: "common" },
      ],
      gold: 306,
      diamonds: 7,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 20,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "plate_helm", rarity: "uncommon" },
        { baseId: "might_ring", rarity: "common" },
      ],
      gold: 546,
      diamonds: 12,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 25,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "plate_helm", rarity: "uncommon" },
        { baseId: "might_ring", rarity: "uncommon" },
      ],
      gold: 666,
      diamonds: 14,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 30,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "plate_helm", rarity: "uncommon" },
        { baseId: "might_ring", rarity: "uncommon" },
      ],
      gold: 786,
      diamonds: 17,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 5,
      items: [
        { baseId: "vitality_amulet", rarity: "common" },
        { baseId: "dex_bow", rarity: "uncommon" },
      ],
      gold: 194,
      diamonds: 5,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 10,
      items: [
        { baseId: "vitality_amulet", rarity: "common" },
        { baseId: "dex_bow", rarity: "rare" },
      ],
      gold: 314,
      diamonds: 7,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 20,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "dex_bow", rarity: "rare" },
      ],
      gold: 554,
      diamonds: 12,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 25,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "dex_bow", rarity: "rare" },
      ],
      gold: 674,
      diamonds: 15,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 30,
      items: [
        { baseId: "vitality_amulet", rarity: "uncommon" },
        { baseId: "dex_bow", rarity: "rare" },
      ],
      gold: 794,
      diamonds: 17,
    },
  ]

  // Feature 011 T015: the stage number is the 4th parameter; the pre-existing fields are the same
  // on every stage.
  for (const golden of goldenChests) {
    for (const stageNumber of [1, 5]) {
      it(`seed ${golden.seed.slice(0, 8)} chest ${golden.index} wave ${golden.wave} stage ${stageNumber}`, () => {
        const roll = rollChestLoot(
          golden.wave,
          true,
          createRng(deriveSeed(golden.seed, "chest:" + golden.index)).next,
          scalesOf(stageNumber),
          stageNumber
        )
        expect(roll.items).toEqual(golden.items)
        expect(roll.gold).toBe(golden.gold)
        expect(roll.diamonds).toBe(golden.diamonds)
      })
    }
  }
})


// Feature 012 T014 (research R10, SC-005; US3 AC5): the scroll hit, rank and stones of the same
// seeded chests as the table above, captured AFTER the change from the stage-based model (stage
// scales of a normal run at factor 1). Items, gold and diamonds are pinned unchanged above; these
// are new literals, because the scroll and stone chances changed (FR-005a).
describe("boss chest material golden values (feature 012 T014)", () => {
  const materialGoldens: {
    seed: string
    index: number
    wave: number
    stage: number
    scrollRank: ScrollRank | null
    stones: number
    purity: number
  }[] = [
    { seed: "00000000000000000000000000000001", index: 0, wave: 5, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 5, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 10, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 10, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 20, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 20, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 25, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 25, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 30, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 30, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 5, stage: 1, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 5, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 10, stage: 1, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 10, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 20, stage: 1, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 20, stage: 5, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 25, stage: 1, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 25, stage: 5, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 30, stage: 1, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 30, stage: 5, scrollRank: "low", stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 5, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 5, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 10, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 10, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 20, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 20, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 25, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 25, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 30, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 30, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 5, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 5, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 10, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 10, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 20, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 20, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 25, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 25, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 30, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 30, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 5, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 5, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 10, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 10, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 20, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 20, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 25, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 25, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 30, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 30, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 5, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 5, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 10, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 10, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 20, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 20, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 25, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 25, stage: 5, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 30, stage: 1, scrollRank: null, stones: 0, purity: 0 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 30, stage: 5, scrollRank: null, stones: 0, purity: 0 },
  ]

  for (const golden of materialGoldens) {
    it(`seed ${golden.seed.slice(0, 8)} chest ${golden.index} wave ${golden.wave} stage ${golden.stage}`, () => {
      const roll = rollChestLoot(
        golden.wave,
        true,
        createRng(deriveSeed(golden.seed, "chest:" + golden.index)).next,
        scalesOf(golden.stage),
        golden.stage
      )
      expect(roll.scrollRank).toBe(golden.scrollRank)
      expect(roll.enhancementStones).toBe(golden.stones)
      expect(roll.purityStones).toBe(golden.purity)
    })
  }
})


// Feature 011 T015 (research R7, FR-010, SC-007), moved to the stage scales by feature 012 T014
// (reason: "feature 012: stage-based model"): the stone draws follow the scroll hit in a boss chest.
describe("rollChestLoot — stones (feature 011, stage-based model feature 012)", () => {
  // Boss chest, 2 items, then gold and diamonds: 7 draws, then the scroll hit (a miss).
  const BEFORE_STONES = [0.9, 0, 0, 0, 0, 0.5, 0.5, 0.99]
  const roll = (wave: number, draws: number[], stageNumber = 1) =>
    rollChestLoot(wave, true, sequence(draws), scalesOf(stageNumber), stageNumber)

  it("gives an Enhancement Stone iff the draw after the scroll hit is below the boss chance", () => {
    const chance = materialDropChance(scalesOf(1), "stone", "boss", 10)
    const hit = roll(10, [...BEFORE_STONES, chance - 1e-9, 0.99])
    const miss = roll(10, [...BEFORE_STONES, chance, 0.99])
    expect(hit.enhancementStones).toBe(1)
    expect(hit.purityStones).toBe(0)
    expect(miss.enhancementStones).toBe(0)
  })

  it("draws the Purity Stone from the next draw, below its own chance", () => {
    const chance = materialDropChance(scalesOf(1), "purity", "boss", 10)
    const hit = roll(10, [...BEFORE_STONES, 0.99, chance - 1e-9])
    const miss = roll(10, [...BEFORE_STONES, 0.99, chance])
    expect(hit.purityStones).toBe(1)
    expect(hit.enhancementStones).toBe(0)
    expect(miss.purityStones).toBe(0)
  })

  it("uses the stage's scales", () => {
    const stageFiveChance = materialDropChance(scalesOf(5), "stone", "boss", 20)
    const stageOneChance = materialDropChance(scalesOf(1), "stone", "boss", 20)
    expect(stageFiveChance).not.toBe(stageOneChance)
    const between = (stageOneChance + stageFiveChance) / 2
    const draws = [...BEFORE_STONES, between, 0.99]
    const higherStage = stageFiveChance > stageOneChance ? 5 : 1
    const lowerStage = higherStage === 5 ? 1 : 5
    expect(roll(20, draws, higherStage).enhancementStones).toBe(1)
    expect(roll(20, draws, lowerStage).enhancementStones).toBe(0)
  })

  it("uses the factor of the run", () => {
    const chance = materialDropChance(scalesOf(1), "stone", "boss", 10)
    const draws = [...BEFORE_STONES, chance / 2, 0.99]
    const atFull = rollChestLoot(10, true, sequence(draws), scalesOf(1, 1), 1)
    const atTenth = rollChestLoot(10, true, sequence(draws), scalesOf(1, 0.1), 1)
    expect(atFull.enhancementStones).toBe(1)
    expect(atTenth.enhancementStones).toBe(0)
  })
})


// Feature 012 T002 (guarding; research R10, FR-006, SC-005): how many rng draws a seeded boss chest
// consumes today, captured from the code before feature 012 touched the loot rules. The count
// covers items, gold, diamonds, the rare scroll roll (waves 20 and later) and the two stone draws
// (feature 011). T014 asserts against it: a boss chest at wave 20+ without a scroll keeps this
// count, wave 10 gains one scroll-hit draw, and a chest with a scroll hit draws one more (the rank).
// The items, gold and diamonds of the same chests are pinned by "boss chest golden values" above.
describe("boss chest draw counts (feature 012 T002 numbers, T014 assertions)", () => {
  const drawCounts = [
    { seed: "00000000000000000000000000000001", index: 0, wave: 10, items: 3, draws: 11 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 20, items: 3, draws: 12 },
    { seed: "00000000000000000000000000000001", index: 0, wave: 30, items: 3, draws: 12 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 10, items: 3, draws: 11 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 20, items: 3, draws: 12 },
    { seed: "00000000000000000000000000000001", index: 1, wave: 30, items: 3, draws: 12 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 10, items: 3, draws: 11 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 20, items: 3, draws: 12 },
    { seed: "0123456789abcdef0123456789abcdef", index: 0, wave: 30, items: 3, draws: 12 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 10, items: 2, draws: 9 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 20, items: 2, draws: 10 },
    { seed: "0123456789abcdef0123456789abcdef", index: 1, wave: 30, items: 2, draws: 10 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 10, items: 3, draws: 11 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 20, items: 3, draws: 12 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 0, wave: 30, items: 3, draws: 12 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 10, items: 2, draws: 9 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 20, items: 2, draws: 10 },
    { seed: "ffffffffffffffffffffffffffffffff", index: 1, wave: 30, items: 2, draws: 10 },
  ]

  for (const golden of drawCounts) {
    it(`seed ${golden.seed.slice(0, 8)} chest ${golden.index} wave ${golden.wave} consumed ${golden.draws} draws before feature 012`, () => {
      const next = createRng(deriveSeed(golden.seed, "chest:" + golden.index)).next
      let consumed = 0
      const counting: Rng = () => {
        consumed++
        return next()
      }
      const roll = rollChestLoot(golden.wave, true, counting, scalesOf(1), 1)
      expect(roll.items.length).toBe(golden.items)
      // Feature 012 T014: wave 10 gains the scroll-hit draw (waves 20 and later drew it already);
      // a scroll hit adds the rank, drawn last.
      const scrollHitDraw = golden.wave < 20 ? 1 : 0
      const rankDraw = roll.scrollRank === null ? 0 : 1
      expect(consumed).toBe(golden.draws + scrollHitDraw + rankDraw)
    })
  }
})
