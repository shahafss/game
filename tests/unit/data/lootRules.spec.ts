import { describe, expect, it } from "vitest"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { ENHANCEABLE_SLOTS } from "@/data/itemOptions.config"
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
  gearDropChance,
  goldForKill,
  hardGearChanceFactor,
  rollChestLoot,
  rollGearDrop,
} from "@/data/loot.rules"
import { chestGearChance, gearRarityOdds } from "@/data/gearRarity.rules"
import { waveCountForStage } from "@/data/stages.config"
import { effectiveWaveDefinition } from "@/data/waves.config"
import type { Difficulty } from "@/types/stages"
import {
  chestMaterialChance,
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

// Feature 014 T002 (reason: "a chest draws the drop option chance last, on every chest"): a
// sequence ends with one 0.99 draw, a miss of the 3% drop option chance, so the sequences written
// before feature 014 keep their meaning. The consumed counts of chest tests grew by 1.
const DROP_OPTION_MISS = 0.99

const sequence = (values: number[]): Sequence => {
  const drawn = [...values, DROP_OPTION_MISS]
  let index = 0
  const rng = () => {
    if (index >= drawn.length) throw new Error("random sequence exhausted")
    return drawn[index++]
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

const rollChest = (wave: number, rng: Rng, stageNumber = 1): ChestRolls => {
  const { items, gold, diamonds, scrollRank } = rollChestLoot(
    wave,
    rng,
    scalesOf(stageNumber),
    stageNumber,
    1
  )
  return { items, gold, diamonds, scrollRank }
}
// Catalog order decides which base a draw picks: floor(draw * 21) (feature 008; it was * 6 before).
const BASE_IDS = Object.keys(ITEM_CATALOG)
const SWORD = "dex_sword" // draw 0.0 -> index 0
const CLOTH_HOOD = "cloth_hood" // draw 0.5 -> index 10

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

describe("rollChestLoot — boss chest (feature 013: a gear chance, at most one item)", () => {
  // Reason for the rewrite: "feature 013: one item per chest with a gear chance, FR-008, FR-010".
  it("holds one item on a hit, with the wave's gold and diamonds", () => {
    // wave 10 (gear chance 0.25): gold 20 + 80 + 0.5 * 20 = 110, times 3
    const rng = sequence([0.1, 0.5, 0.0, 0.5, 0.5, ...NO_MATERIALS])

    const rewards = rollChest(10, rng)

    expect(rewards).toEqual({
      items: [{ baseId: CLOTH_HOOD, rarity: "common" }],
      gold: 330,
      diamonds: 6, // floor(10 * 0.5 + 0.5 * 3) = 6
      scrollRank: null, // 0.99 misses the scroll hit
    })
    expect(rng.consumed()).toBe(9)
  })

  it("holds no item on a miss and still gives the same gold and diamonds", () => {
    const rng = sequence([0.25, 0.5, 0.0, 0.5, 0.5, ...NO_MATERIALS])

    const rewards = rollChest(10, rng)

    expect(rewards.items).toEqual([])
    expect(rewards.gold).toBe(330)
    expect(rewards.diamonds).toBe(6)
    expect(rng.consumed()).toBe(9)
  })

  it("gives at least 1 diamond at wave 1", () => {
    const rewards = rollChest(1, sequence([0.9, 0, 0, 0, 0, ...NO_MATERIALS]))
    expect(rewards.diamonds).toBe(1) // floor(0.5 + 0) = 0, raised to 1
    expect(rewards.gold).toBe(84) // round((20 + 8 + 0) * 3)
  })

  it("grows diamonds with the wave", () => {
    const rewards = rollChest(20, sequence([0.9, 0, 0, 0.5, 0.99, ...NO_MATERIALS]))
    expect(rewards.diamonds).toBe(12) // floor(10 + 0.99 * 3)
    expect(rewards.gold).toBe(570) // round((20 + 160 + 10) * 3)
  })

  it("rounds gold after the boss multiplier", () => {
    const rewards = rollChest(3, sequence([0.9, 0, 0, 0.3, 0, ...NO_MATERIALS]))
    expect(rewards.gold).toBe(150) // round((20 + 24 + 6) * 3)
  })
})

describe("rollChestLoot — scrolls from the budget (feature 012 T014)", () => {
  // Boss chest (feature 013): a gear miss, base, rarity, gold, diamonds; then the scroll hit, the
  // stone, the Purity Stone and (on a hit) the rank.
  const BEFORE_MATERIALS = [0.9, 0, 0, 0.5, 0.5]
  const rollWith = (
    wave: number,
    materialDraws: number[],
    stageNumber = 1,
    factor = 1
  ): { roll: ReturnType<typeof rollChestLoot>; consumed: number } => {
    const rng = sequence([...BEFORE_MATERIALS, ...materialDraws])
    const roll = rollChestLoot(wave, rng, scalesOf(stageNumber, factor), stageNumber, 1)
    return { roll, consumed: rng.consumed() }
  }

  it("hits iff the first draw after the diamonds is below the boss chance, at every boss wave", () => {
    for (const wave of [10, 20, 30]) {
      const chance = chestMaterialChance(scalesOf(1), "scroll", wave, 1)
      expect(chance).toBeGreaterThan(0.05)
      expect(chance).toBeLessThan(0.3)
      expect(rollWith(wave, [chance - 1e-9, 0.99, 0.99, 0.5]).roll.scrollRank).not.toBeNull()
      expect(rollWith(wave, [chance, 0.99, 0.99, 0.5]).roll.scrollRank).toBeNull()
    }
  })

  // feature 013 T014: the chest's material chance is shared by the wave's bosses (research R6)
  it("takes bossCount into the material chance: with 2 bosses the hit edge is half as high", () => {
    const scales = scalesOf(21)
    const whole = chestMaterialChance(scales, "scroll", 20, 1)
    const half = chestMaterialChance(scales, "scroll", 20, 2)
    expect(half).toBeCloseTo(whole / 2, 12)
    const rollFor = (bossCount: number, scrollDraw: number) =>
      rollChestLoot(
        20,
        sequence([...BEFORE_MATERIALS, scrollDraw, 0.99, 0.99, 0.5]),
        scales,
        21,
        bossCount
      )
    const between = (whole + half) / 2
    expect(rollFor(1, between).scrollRank).not.toBeNull()
    expect(rollFor(2, between).scrollRank).toBeNull()
    expect(rollFor(2, half - 1e-9).scrollRank).not.toBeNull()
  })

  it("draws the rank last: a miss consumes 3 numbers after the diamonds, a hit 4 (plus the drop option chance, feature 014)", () => {
    for (const wave of [10, 20, 30]) {
      expect(rollWith(wave, [0.99, 0.99, 0.99]).consumed).toBe(5 + 3 + 1)
      expect(rollWith(wave, [0, 0.99, 0.99, 0.5]).consumed).toBe(5 + 4 + 1)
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
    const chanceAtOne = chestMaterialChance(scalesOf(1), "scroll", wave, 1)
    const between = chanceAtOne / 2
    expect(rollWith(wave, [between, 0.99, 0.99, 0.5], 1, 1).roll.scrollRank).not.toBeNull()
    expect(rollWith(wave, [between, 0.99, 0.99, 0.5], 1, 0.1).roll.scrollRank).toBeNull()
    for (let draw = 0; draw < 1; draw += 0.01) {
      const atTenth = rollWith(wave, [draw, 0.99, 0.99, 0.5], 1, 0.1).roll.scrollRank
      const atOne = rollWith(wave, [draw, 0.99, 0.99, 0.5], 1, 1).roll.scrollRank
      if (atTenth !== null) expect(atOne).not.toBeNull()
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
        const roll = rollChestLoot(wave, rng, scalesOf(stageNumber), stageNumber, 1)
        if (roll.scrollRank !== null) hits++
      }
      const chance = chestMaterialChance(scalesOf(stageNumber), "scroll", wave, 1)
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

describe("rollChestLoot — rarity by stage (feature 013 T008, FR-008)", () => {
  // The probe sequence: a gear hit, the base, then the rarity draw.
  const itemRarityAt = (stage: number, rarityDraw: number): Rarity | undefined =>
    rollChestLoot(
      10,
      sequence([0.0, 0.5, rarityDraw, 0.5, 0.5, ...NO_MATERIALS]),
      scalesOf(stage),
      stage,
      1
    ).items[0]?.rarity

  it("gives only common on stage 1 and only the newest tier on stages 20 and 35", () => {
    for (const draw of [0, 0.3, 0.7, 0.999]) {
      expect(itemRarityAt(1, draw)).toBe("common")
      expect(itemRarityAt(20, draw)).toBe("rare")
      expect(itemRarityAt(35, draw)).toBe("epic")
    }
  })

  it("rolls the rarity draw against the chest odds of the stage (legendary first)", () => {
    const legendary = gearRarityOdds("chest", 45).legendary
    expect(legendary).toBeGreaterThan(0)
    expect(itemRarityAt(45, legendary - 1e-9)).toBe("legendary")
    expect(itemRarityAt(45, legendary)).toBe("epic")
    expect(itemRarityAt(45, 0.999)).toBe("epic")
  })

  it("does not depend on the wave", () => {
    const at = (wave: number): Rarity | undefined =>
      rollChestLoot(
        wave,
        sequence([0.0, 0.5, 0.5, 0.5, 0.5, ...NO_MATERIALS]),
        { scroll: 0, stone: 0, purity: 0 }, // late waves would make the scroll chance 1
        20,
        1
      ).items[0]?.rarity
    expect(at(10)).toBe("rare")
    expect(at(30)).toBe("rare")
    expect(at(60)).toBe("rare")
  })

  it("holds an item in about the gear chance of the wave, over 10,000 seeded chests", () => {
    const chestCount = 10_000
    for (const [stage, wave, allowed] of [
      [1, 10, ["common"]],
      [20, 10, ["rare"]],
      [50, 30, ["epic", "legendary"]],
    ] as const) {
      let withItem = 0
      for (let chest = 0; chest < chestCount; chest++) {
        const rng = createRng(
          deriveSeed("0123456789abcdef0123456789abcdef", `${stage}:${chest}`)
        ).next
        const roll = rollChestLoot(wave, rng, scalesOf(stage), stage, 1)
        expect(roll.items.length).toBeLessThanOrEqual(1)
        if (roll.items.length === 1) {
          withItem++
          expect(allowed as readonly Rarity[]).toContain(roll.items[0].rarity)
        }
      }
      expect(Math.abs(withItem / chestCount - chestGearChance(wave))).toBeLessThan(0.02)
    }
  })
})

// Feature 013 T008 (FR-012, guarding): the below-frontier material factor never touches gear. A chest
// rolled with the same seed, index and stage holds the same item (or none) at factor 1 and 0.1.
describe("rollChestLoot — gear ignores the material factor (FR-012)", () => {
  it("gives the same items at factor 1 and 0.1 over seeds, indices, waves and stages", () => {
    const seeds = [
      "00000000000000000000000000000001",
      "0123456789abcdef0123456789abcdef",
      "ffffffffffffffffffffffffffffffff",
    ]
    for (const seed of seeds) {
      for (const stage of [1, 20, 50]) {
        for (const wave of [10, 20, 30]) {
          for (let index = 0; index < 20; index++) {
            const rollAt = (factor: number) =>
              rollChestLoot(
                wave,
                createRng(deriveSeed(seed, "chest:" + index)).next,
                scalesOf(stage, factor),
                stage,
                1
              )
            expect(rollAt(0.1).items, `${seed.slice(0, 8)} s${stage} w${wave} i${index}`).toEqual(
              rollAt(1).items
            )
          }
        }
      }
    }
  })
})

describe("rollChestLoot — draw order and the gear chance (feature 013 T008, SC-005)", () => {
  const NO_SCALES: MaterialDropScales = { scroll: 0, stone: 0, purity: 0 }

  it("uses draw 1 for the gear chance, 2 for the base, 3 for the rarity, 4 gold, 5 diamonds", () => {
    // Stage 45: the chest odds have a legendary share, so draw 3 shows in the rarity.
    const legendary = gearRarityOdds("chest", 45).legendary
    const rng = sequence([0.1, 0.5, legendary / 2, 0.5, 0.5, 0.99, 0.99, 0.99])
    const roll = rollChestLoot(10, rng, NO_SCALES, 45, 1)

    expect(roll.items).toEqual([{ baseId: CLOTH_HOOD, rarity: "legendary" }])
    expect(roll.gold).toBe(330) // round((20 + 80 + 0.5 * 20) * 3)
    expect(roll.diamonds).toBe(6) // floor(5 + 0.5 * 3)
    expect(rng.consumed()).toBe(9)
  })

  it("holds an item iff draw 1 is below chestGearChance(wave), and draws the same on a miss", () => {
    for (const wave of [10, 20, 30]) {
      const chance = chestGearChance(wave)
      const hitRng = sequence([chance - 1e-9, 0.5, 0.5, 0.5, 0.5, 0.99, 0.99, 0.99])
      const missRng = sequence([chance, 0.5, 0.5, 0.5, 0.5, 0.99, 0.99, 0.99])
      const hit = rollChestLoot(wave, hitRng, NO_SCALES, 20, 1)
      const miss = rollChestLoot(wave, missRng, NO_SCALES, 20, 1)
      expect(hit.items.length).toBe(1)
      expect(miss.items).toEqual([])
      expect(miss.gold).toBe(hit.gold)
      expect(miss.diamonds).toBe(hit.diamonds)
      expect(hitRng.consumed()).toBe(9)
      expect(missRng.consumed()).toBe(9)
    }
  })

  it("draws a 9th number for the rank on a scroll hit, on a hit and on a miss", () => {
    const scales = scalesOf(1)
    for (const gearDraw of [0.0, 0.99]) {
      const rng = sequence([gearDraw, 0.5, 0.5, 0.5, 0.5, 0.0, 0.99, 0.99, 0.5])
      const roll = rollChestLoot(10, rng, scales, 1, 1)
      expect(roll.scrollRank).not.toBeNull()
      expect(rng.consumed()).toBe(10)
    }
  })

  it("makes the chest hold one item whatever draw 1 is when forceGear is on (FR-022)", () => {
    const withoutForce = rollChestLoot(
      10,
      sequence([0.99, 0.5, 0.0, 0.5, 0.5, 0.99, 0.99, 0.99]),
      NO_SCALES,
      1,
      0
    )
    const forceRng = sequence([0.99, 0.5, 0.0, 0.5, 0.5, 0.99, 0.99, 0.99])
    const forced = rollChestLoot(10, forceRng, NO_SCALES, 1, 0, true)
    expect(withoutForce.items).toEqual([])
    expect(forced.items).toEqual([{ baseId: CLOTH_HOOD, rarity: "common" }])
    expect(forced.gold).toBe(withoutForce.gold)
    expect(forceRng.consumed()).toBe(9)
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

describe("rollGearDrop (feature 013: rarity bands, FR-008)", () => {
  // Draw order: regular = base then rarity; elite = rarity then base. Two draws either way.
  it("rolls a regular drop from the base draw, then the rarity draw of the stage", () => {
    const rare = sequence([0.5, 0.0])
    const uncommon = sequence([0.5, 0.999])

    expect(rollGearDrop(rare, "regular", 20)).toEqual({ baseId: CLOTH_HOOD, rarity: "rare" })
    expect(rare.consumed()).toBe(2)
    expect(rollGearDrop(uncommon, "regular", 20)).toEqual({
      baseId: CLOTH_HOOD,
      rarity: "uncommon",
    })
  })

  it("rolls only common on stage 3, whatever the draws", () => {
    for (const draw of [0, 0.4, 0.999]) {
      expect(rollGearDrop(sequence([0.5, draw]), "regular", 3).rarity).toBe("common")
      expect(rollGearDrop(sequence([draw, 0.5]), "elite", 3).rarity).toBe("common")
    }
  })

  it("rolls an elite drop from the rarity draw first, then the base", () => {
    const rare = sequence([0.0, 0.5])
    const uncommon = sequence([0.99, 0.0])

    expect(rollGearDrop(rare, "elite", 20)).toEqual({ baseId: CLOTH_HOOD, rarity: "rare" })
    expect(rare.consumed()).toBe(2)
    expect(rollGearDrop(uncommon, "elite", 20)).toEqual({ baseId: SWORD, rarity: "uncommon" })
  })

  it("can pick every base in the catalog", () => {
    const picked = BASE_IDS.map(
      (_, index) =>
        rollGearDrop(sequence([(index + 0.5) / BASE_IDS.length, 0.5]), "regular", 1).baseId
    )
    expect(picked).toEqual(BASE_IDS)
  })

  // SC-003: each of the seven slots gets about 1/7 of the gear drops.
  it("drops every slot about one seventh of the time over 20,000 seeded rolls", () => {
    const rolls = 20_000
    const rng = createRng("0123456789abcdef0123456789abcdef").next
    const slotCounts = new Map<EquipSlot, number>()
    for (let roll = 0; roll < rolls; roll++) {
      const slot = ITEM_CATALOG[rollGearDrop(rng, "regular", 1).baseId].slot
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1)
    }

    for (const slot of EQUIP_SLOTS) {
      const share = (slotCounts.get(slot) ?? 0) / rolls
      expect(Math.abs(share - 1 / 7), slot).toBeLessThanOrEqual(0.01)
    }
  })

  it("is deterministic for the same sequence", () => {
    expect(rollGearDrop(sequence([0.7, 0.2]), "elite", 30)).toEqual(
      rollGearDrop(sequence([0.7, 0.2]), "elite", 30)
    )
  })
})

describe("gear drop chances", () => {
  it("keeps today's values", () => {
    expect(GEAR_DROP_CHANCE_REGULAR).toBe(0.01)
    expect(GEAR_DROP_CHANCE_ELITE).toBe(0.05)
  })
})

// Feature 013 T008 (research R5; FR-011, SC-006): the hard stage's per-kill gear chance factor,
// recomputed here from the wave tables and the chest gear chance.
const expectedHardFactor = (stageNumber: number): number => {
  const waveCount = waveCountForStage(stageNumber)
  const killItems = (difficulty: Difficulty): number => {
    let items = 0
    for (let wave = 1; wave <= waveCount; wave++) {
      const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
      const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
      for (const entry of definition.composition) {
        const chance = entry.archetype === "elite" ? 0.05 : 0.01
        items += definition.quantity * (entry.weight / totalWeight) * chance
      }
    }
    return items
  }
  const chestItems = (difficulty: Difficulty): number => {
    let items = 0
    for (let wave = 1; wave <= waveCount; wave++) {
      items +=
        effectiveWaveDefinition(stageNumber, wave, difficulty).bossCount * chestGearChance(wave)
    }
    return items
  }
  return (
    (1.5 * (killItems("normal") + chestItems("normal")) - chestItems("hard")) / killItems("hard")
  )
}

describe("hardGearChanceFactor and gearDropChance (feature 013 T008)", () => {
  it("is in (0, 1) on stages 1-50 and equals the derivation", () => {
    for (let stage = 1; stage <= 50; stage++) {
      const factor = hardGearChanceFactor(stage)
      expect(factor).toBeGreaterThan(0)
      expect(factor).toBeLessThan(1)
      expect(Math.abs(factor - expectedHardFactor(stage)), `stage ${stage}`).toBeLessThan(1e-12)
    }
  })

  it("is about 0.266 on stage 1 and 0.293 on stage 41 (research R5)", () => {
    expect(Math.abs(hardGearChanceFactor(1) - 0.266)).toBeLessThan(0.005)
    expect(Math.abs(hardGearChanceFactor(41) - 0.293)).toBeLessThan(0.005)
  })

  it("is memoized per stage", () => {
    expect(hardGearChanceFactor(12)).toBe(hardGearChanceFactor(12))
  })

  it("gives 1% / 5% on normal and the factor of the stage on hard", () => {
    for (const stage of [1, 5, 20, 41, 50]) {
      expect(gearDropChance(false, "normal", stage)).toBe(0.01)
      expect(gearDropChance(true, "normal", stage)).toBe(0.05)
      expect(gearDropChance(false, "hard", stage)).toBe(0.01 * hardGearChanceFactor(stage))
      expect(gearDropChance(true, "hard", stage)).toBe(0.05 * hardGearChanceFactor(stage))
    }
  })
})

// Feature 013 T008 (research R4; FR-016, SC-005): golden chest loot for seeded boss chests, re-pinned
// from the code AFTER the rarity bands, the one-item chest and the new draw order (reason: "feature
// 013: the item-count draw is gone and the gear chance comes first, so items, gold, diamonds and
// materials for a seed changed by design"). Replaces the features 010-012 tables. T014 re-pins the
// material columns once more (per-wave budget, bosses share a chest's chance).
describe("boss chest golden values (feature 013 T008)", () => {
  const goldenChests: {
    seed: string
    index: number
    wave: number
    stage: number
    items: { baseId: string; rarity: string }[]
    gold: number
    diamonds: number
    scrollRank: ScrollRank | null
    stones: number
    purity: number
  }[] = [
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 10,
      stage: 1,
      items: [{ baseId: "leather_boots", rarity: "common" }],
      gold: 352,
      diamonds: 7,
      scrollRank: "low",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 10,
      stage: 20,
      items: [{ baseId: "leather_boots", rarity: "rare" }],
      gold: 352,
      diamonds: 7,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 10,
      stage: 50,
      items: [{ baseId: "leather_boots", rarity: "epic" }],
      gold: 352,
      diamonds: 7,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 20,
      stage: 1,
      items: [{ baseId: "leather_boots", rarity: "common" }],
      gold: 592,
      diamonds: 12,
      scrollRank: "low",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 20,
      stage: 20,
      items: [{ baseId: "leather_boots", rarity: "rare" }],
      gold: 592,
      diamonds: 12,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 20,
      stage: 50,
      items: [{ baseId: "leather_boots", rarity: "epic" }],
      gold: 592,
      diamonds: 12,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 30,
      stage: 1,
      items: [{ baseId: "leather_boots", rarity: "common" }],
      gold: 832,
      diamonds: 17,
      scrollRank: "low",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 30,
      stage: 20,
      items: [{ baseId: "leather_boots", rarity: "rare" }],
      gold: 832,
      diamonds: 17,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 0,
      wave: 30,
      stage: 50,
      items: [{ baseId: "leather_boots", rarity: "epic" }],
      gold: 832,
      diamonds: 17,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 10,
      stage: 1,
      items: [{ baseId: "reach_ring", rarity: "common" }],
      gold: 310,
      diamonds: 7,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 10,
      stage: 20,
      items: [{ baseId: "reach_ring", rarity: "rare" }],
      gold: 310,
      diamonds: 7,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 10,
      stage: 50,
      items: [{ baseId: "reach_ring", rarity: "epic" }],
      gold: 310,
      diamonds: 7,
      scrollRank: "high",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 20,
      stage: 1,
      items: [{ baseId: "reach_ring", rarity: "common" }],
      gold: 550,
      diamonds: 12,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 20,
      stage: 20,
      items: [{ baseId: "reach_ring", rarity: "rare" }],
      gold: 550,
      diamonds: 12,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 20,
      stage: 50,
      items: [{ baseId: "reach_ring", rarity: "epic" }],
      gold: 550,
      diamonds: 12,
      scrollRank: "high",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 30,
      stage: 1,
      items: [{ baseId: "reach_ring", rarity: "common" }],
      gold: 790,
      diamonds: 17,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 30,
      stage: 20,
      items: [{ baseId: "reach_ring", rarity: "rare" }],
      gold: 790,
      diamonds: 17,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "00000000000000000000000000000001",
      index: 1,
      wave: 30,
      stage: 50,
      items: [{ baseId: "reach_ring", rarity: "epic" }],
      gold: 790,
      diamonds: 17,
      scrollRank: "high",
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 10,
      stage: 1,
      items: [],
      gold: 322,
      diamonds: 7,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 10,
      stage: 20,
      items: [],
      gold: 322,
      diamonds: 7,
      scrollRank: null,
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 10,
      stage: 50,
      items: [],
      gold: 322,
      diamonds: 7,
      scrollRank: null,
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 20,
      stage: 1,
      items: [{ baseId: "leather_cap", rarity: "common" }],
      gold: 562,
      diamonds: 12,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 20,
      stage: 20,
      items: [{ baseId: "leather_cap", rarity: "rare" }],
      gold: 562,
      diamonds: 12,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 20,
      stage: 50,
      items: [{ baseId: "leather_cap", rarity: "epic" }],
      gold: 562,
      diamonds: 12,
      scrollRank: null,
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 30,
      stage: 1,
      items: [{ baseId: "leather_cap", rarity: "common" }],
      gold: 802,
      diamonds: 17,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 30,
      stage: 20,
      items: [{ baseId: "leather_cap", rarity: "rare" }],
      gold: 802,
      diamonds: 17,
      scrollRank: "low",
      stones: 1,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      wave: 30,
      stage: 50,
      items: [{ baseId: "leather_cap", rarity: "epic" }],
      gold: 802,
      diamonds: 17,
      scrollRank: null,
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 10,
      stage: 1,
      items: [],
      gold: 315,
      diamonds: 5,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 10,
      stage: 20,
      items: [],
      gold: 315,
      diamonds: 5,
      scrollRank: "low",
      stones: 1,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 10,
      stage: 50,
      items: [],
      gold: 315,
      diamonds: 5,
      scrollRank: "low",
      stones: 1,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 20,
      stage: 1,
      items: [],
      gold: 555,
      diamonds: 10,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 20,
      stage: 20,
      items: [],
      gold: 555,
      diamonds: 10,
      scrollRank: "low",
      stones: 1,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 20,
      stage: 50,
      items: [],
      gold: 555,
      diamonds: 10,
      scrollRank: "low",
      stones: 1,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 30,
      stage: 1,
      items: [],
      gold: 795,
      diamonds: 15,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 30,
      stage: 20,
      items: [],
      gold: 795,
      diamonds: 15,
      scrollRank: "low",
      stones: 1,
      purity: 0,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      wave: 30,
      stage: 50,
      items: [],
      gold: 795,
      diamonds: 15,
      scrollRank: "low",
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 10,
      stage: 1,
      items: [],
      gold: 324,
      diamonds: 6,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 10,
      stage: 20,
      items: [],
      gold: 324,
      diamonds: 6,
      scrollRank: null,
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 10,
      stage: 50,
      items: [],
      gold: 324,
      diamonds: 6,
      scrollRank: null,
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 20,
      stage: 1,
      items: [{ baseId: "vitality_amulet", rarity: "common" }],
      gold: 564,
      diamonds: 11,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 20,
      stage: 20,
      items: [{ baseId: "vitality_amulet", rarity: "rare" }],
      gold: 564,
      diamonds: 11,
      scrollRank: null,
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 20,
      stage: 50,
      items: [{ baseId: "vitality_amulet", rarity: "epic" }],
      gold: 564,
      diamonds: 11,
      scrollRank: null,
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 30,
      stage: 1,
      items: [{ baseId: "vitality_amulet", rarity: "common" }],
      gold: 804,
      diamonds: 16,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 30,
      stage: 20,
      items: [{ baseId: "vitality_amulet", rarity: "rare" }],
      gold: 804,
      diamonds: 16,
      scrollRank: null,
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 0,
      wave: 30,
      stage: 50,
      items: [{ baseId: "vitality_amulet", rarity: "epic" }],
      gold: 804,
      diamonds: 16,
      scrollRank: null,
      stones: 1,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 10,
      stage: 1,
      items: [],
      gold: 305,
      diamonds: 7,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 10,
      stage: 20,
      items: [],
      gold: 305,
      diamonds: 7,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 10,
      stage: 50,
      items: [],
      gold: 305,
      diamonds: 7,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 20,
      stage: 1,
      items: [],
      gold: 545,
      diamonds: 12,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 20,
      stage: 20,
      items: [],
      gold: 545,
      diamonds: 12,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 20,
      stage: 50,
      items: [],
      gold: 545,
      diamonds: 12,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 30,
      stage: 1,
      items: [{ baseId: "vitality_amulet", rarity: "common" }],
      gold: 785,
      diamonds: 17,
      scrollRank: null,
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 30,
      stage: 20,
      items: [{ baseId: "vitality_amulet", rarity: "rare" }],
      gold: 785,
      diamonds: 17,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
    {
      seed: "ffffffffffffffffffffffffffffffff",
      index: 1,
      wave: 30,
      stage: 50,
      items: [{ baseId: "vitality_amulet", rarity: "epic" }],
      gold: 785,
      diamonds: 17,
      scrollRank: "medium",
      stones: 0,
      purity: 0,
    },
  ]

  for (const golden of goldenChests) {
    it(`seed ${golden.seed.slice(0, 8)} chest ${golden.index} wave ${golden.wave} stage ${golden.stage}`, () => {
      const roll = rollChestLoot(
        golden.wave,
        createRng(deriveSeed(golden.seed, "chest:" + golden.index)).next,
        scalesOf(golden.stage),
        golden.stage,
        1
      )
      expect(roll.items).toEqual(golden.items)
      expect(roll.gold).toBe(golden.gold)
      expect(roll.diamonds).toBe(golden.diamonds)
      expect(roll.scrollRank).toBe(golden.scrollRank)
      expect(roll.enhancementStones).toBe(golden.stones)
      expect(roll.purityStones).toBe(golden.purity)
    })
  }
})

// Feature 011 T015 (research R7, FR-010, SC-007), moved to the stage scales by feature 012 T014
// (reason: "feature 012: stage-based model"): the stone draws follow the scroll hit in a boss chest.
describe("rollChestLoot — stones (feature 011, stage-based model feature 012)", () => {
  // Boss chest (feature 013): gear miss, base, rarity, gold and diamonds, then the scroll hit (a miss).
  const BEFORE_STONES = [0.9, 0, 0, 0.5, 0.5, 0.99]
  const roll = (wave: number, draws: number[], stageNumber = 1) =>
    rollChestLoot(wave, sequence(draws), scalesOf(stageNumber), stageNumber, 1)

  it("gives an Enhancement Stone iff the draw after the scroll hit is below the boss chance", () => {
    const chance = chestMaterialChance(scalesOf(1), "stone", 10, 1)
    const hit = roll(10, [...BEFORE_STONES, chance - 1e-9, 0.99])
    const miss = roll(10, [...BEFORE_STONES, chance, 0.99])
    expect(hit.enhancementStones).toBe(1)
    expect(hit.purityStones).toBe(0)
    expect(miss.enhancementStones).toBe(0)
  })

  it("draws the Purity Stone from the next draw, below its own chance", () => {
    const chance = chestMaterialChance(scalesOf(1), "purity", 10, 1)
    const hit = roll(10, [...BEFORE_STONES, 0.99, chance - 1e-9])
    const miss = roll(10, [...BEFORE_STONES, 0.99, chance])
    expect(hit.purityStones).toBe(1)
    expect(hit.enhancementStones).toBe(0)
    expect(miss.purityStones).toBe(0)
  })

  it("uses the stage's scales", () => {
    const stageFiveChance = chestMaterialChance(scalesOf(5), "stone", 20, 1)
    const stageOneChance = chestMaterialChance(scalesOf(1), "stone", 20, 1)
    expect(stageFiveChance).not.toBe(stageOneChance)
    const between = (stageOneChance + stageFiveChance) / 2
    const draws = [...BEFORE_STONES, between, 0.99]
    const higherStage = stageFiveChance > stageOneChance ? 5 : 1
    const lowerStage = higherStage === 5 ? 1 : 5
    expect(roll(20, draws, higherStage).enhancementStones).toBe(1)
    expect(roll(20, draws, lowerStage).enhancementStones).toBe(0)
  })

  it("uses the factor of the run", () => {
    const chance = chestMaterialChance(scalesOf(1), "stone", 10, 1)
    const draws = [...BEFORE_STONES, chance / 2, 0.99]
    const atFull = rollChestLoot(10, sequence(draws), scalesOf(1, 1), 1, 1)
    const atTenth = rollChestLoot(10, sequence(draws), scalesOf(1, 0.1), 1, 1)
    expect(atFull.enhancementStones).toBe(1)
    expect(atTenth.enhancementStones).toBe(0)
  })
})

// Feature 013 T008 (research R4, SC-005): a boss chest draws a fixed number of numbers, whatever
// its contents: gear chance, base, rarity, gold, diamonds and the three material draws (8), plus
// the rank on a scroll hit. Replaces feature 012's per-seed table (reason: "feature 013: one item
// per chest, the item-count draw is gone").
describe("boss chest draw counts (feature 013 T008)", () => {
  const seeds = [
    "00000000000000000000000000000001",
    "0123456789abcdef0123456789abcdef",
    "ffffffffffffffffffffffffffffffff",
  ]

  for (const seed of seeds) {
    for (const wave of [10, 20, 30]) {
      it(`seed ${seed.slice(0, 8)} wave ${wave} consumes 9 draws, 10 on a scroll hit`, () => {
        for (let index = 0; index < 20; index++) {
          const next = createRng(deriveSeed(seed, "chest:" + index)).next
          let consumed = 0
          const counting: Rng = () => {
            consumed++
            return next()
          }
          const roll = rollChestLoot(wave, counting, scalesOf(1), 1, 1)
          expect(consumed).toBe(roll.scrollRank === null ? 9 : 10)
        }
      })
    }
  }
})

// Feature 013 T006 (guarding, research R4; FR-016, SC-005): the base of every gear drop for fixed
// seeds, captured from the code before feature 013 touched the loot rules. The bases a seed picks
// must stay the same after the rarity bands: only `rollGearDrop`'s signature changes (T008), not
// which draw picks the base. Rarities, chest contents and materials are not pinned here (they
// change by design, FR-016).
describe("gear drop base golden values (feature 013 T006)", () => {
  const goldenBases: Record<string, string[]> = {
    "00000000000000000000000000000001:gear": [
      "dex_vest",
      "vitality_amulet",
      "might_ring",
      "dex_ring",
      "cloth_sandals",
      "cloth_wraps",
      "dex_vest",
      "cloth_wraps",
      "dex_bow",
      "cloth_robe",
    ],
    "00000000000000000000000000000001:elite": [
      "reach_ring",
      "reach_ring",
      "leather_boots",
      "leather_gloves",
      "dex_vest",
      "cloth_sandals",
      "leather_gloves",
      "dex_staff",
      "cloth_sandals",
      "plate_helm",
    ],
    "0123456789abcdef0123456789abcdef:gear": [
      "cloth_wraps",
      "might_ring",
      "dex_bow",
      "plate_helm",
      "fury_amulet",
      "dex_ring",
      "plate_greaves",
      "cloth_hood",
      "fury_amulet",
      "plate_helm",
    ],
    "0123456789abcdef0123456789abcdef:elite": [
      "dex_ring",
      "might_ring",
      "cloth_hood",
      "dex_amulet",
      "dex_amulet",
      "fury_amulet",
      "dex_ring",
      "cloth_sandals",
      "leather_cap",
      "dex_vest",
    ],
    "ffffffffffffffffffffffffffffffff:gear": [
      "cloth_sandals",
      "plate_helm",
      "dex_vest",
      "plate_cuirass",
      "vitality_amulet",
      "reach_ring",
      "plate_gauntlets",
      "vitality_amulet",
      "dex_sword",
      "cloth_hood",
    ],
    "ffffffffffffffffffffffffffffffff:elite": [
      "leather_cap",
      "dex_sword",
      "dex_ring",
      "dex_staff",
      "leather_gloves",
      "cloth_sandals",
      "might_ring",
      "plate_helm",
      "might_ring",
      "vitality_amulet",
    ],
  }

  for (const [key, expectedBases] of Object.entries(goldenBases)) {
    const [seed, kind] = key.split(":")
    it(`seed ${seed.slice(0, 8)} ${kind} labels 0..9`, () => {
      const bases = expectedBases.map(
        (_, index) =>
          rollGearDrop(
            createRng(deriveSeed(seed, `${kind}:${index}`)).next,
            kind === "elite" ? "elite" : "regular",
            1
          ).baseId
      )
      expect(bases).toEqual(expectedBases)
    })
  }
})

// Feature 014 T002 (research R1-R3; FR-001-FR-004, SC-001): a boss chest's gear item on an
// enhanceable slot has a 3% chance of 1-3 permanent drop options. The chance number is drawn last
// on every chest, so everything drawn before it (the feature 013 golden values) is unchanged.
describe("boss chest drop options (feature 014 T002)", () => {
  const SEED = "0123456789abcdef0123456789abcdef"
  const CHEST_COUNT = 200_000
  const baseDrawCount = (scrollRank: ScrollRank | null): number => (scrollRank === null ? 8 : 9)

  const rollWith = (index: number, forceGear: boolean) => {
    const next = createRng(deriveSeed(SEED, "chest:" + index)).next
    let consumed = 0
    const counting: Rng = () => {
      consumed++
      return next()
    }
    const roll = rollChestLoot(10, counting, scalesOf(1), 1, 1, forceGear)
    return { roll, consumed }
  }

  it("gives 3% of forced-gear chests drop options, split 65/27/8 over 1, 2 and 3", () => {
    let withOptions = 0
    let enhanceableChests = 0
    const byCount = [0, 0, 0, 0]
    for (let index = 0; index < CHEST_COUNT; index++) {
      const { roll } = rollWith(index, true)
      const dropOptions = roll.items[0].dropOptions
      if (!ENHANCEABLE_SLOTS.includes(ITEM_CATALOG[roll.items[0].baseId].slot)) {
        expect(dropOptions).toBeUndefined()
        continue
      }
      enhanceableChests++
      if (dropOptions) {
        withOptions++
        byCount[dropOptions.length]++
      }
    }
    const share = (withOptions / enhanceableChests) * 100
    expect(Math.abs(share - 3)).toBeLessThan(0.3)
    expect(Math.abs((byCount[1] / withOptions) * 100 - 65)).toBeLessThan(2)
    expect(Math.abs((byCount[2] / withOptions) * 100 - 27)).toBeLessThan(2)
    expect(Math.abs((byCount[3] / withOptions) * 100 - 8)).toBeLessThan(2)
  })

  it("never gives an amulet or a ring drop options", () => {
    let seen = 0
    for (let index = 0; index < 5000 && seen < 50; index++) {
      const { roll } = rollWith(index, true)
      if (ENHANCEABLE_SLOTS.includes(ITEM_CATALOG[roll.items[0].baseId].slot)) continue
      seen++
      expect(roll.items[0].dropOptions).toBeUndefined()
    }
    expect(seen).toBeGreaterThan(10)
  })

  it("draws the chance number but never rolls options for a chest without an item", () => {
    let seen = 0
    for (let index = 0; index < 200; index++) {
      const { roll, consumed } = rollWith(index, false)
      if (roll.items.length > 0) continue
      seen++
      expect(consumed).toBe(baseDrawCount(roll.scrollRank) + 1)
    }
    expect(seen).toBeGreaterThan(10)
  })

  it("makes 1 more draw than feature 013, and 1 + 2 x count more when it rolls options", () => {
    let withOptions = 0
    for (let index = 0; index < CHEST_COUNT && withOptions < 20; index++) {
      const { roll, consumed } = rollWith(index, true)
      const dropOptions = roll.items[0].dropOptions
      const base = baseDrawCount(roll.scrollRank) + 1
      if (dropOptions) {
        withOptions++
        expect(consumed).toBe(base + 1 + 2 * dropOptions.length)
      } else {
        expect(consumed).toBe(base)
      }
    }
    expect(withOptions).toBe(20)
  })

  it("never gives a regular or elite gear drop drop options", () => {
    for (let index = 0; index < 2000; index++) {
      const rng = createRng(deriveSeed(SEED, "drop:" + index)).next
      expect(rollGearDrop(rng, "regular", 10).dropOptions).toBeUndefined()
      expect(rollGearDrop(rng, "elite", 10).dropOptions).toBeUndefined()
    }
  })
})
