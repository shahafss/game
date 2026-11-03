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
  rollMiniChestLoot,
} from "@/data/loot.rules"
import { chestGearChance, gearRarityOdds } from "@/data/gearRarity.rules"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { ENEMY_ARCHETYPE_STATS, goldTimeScale } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import { splitShare } from "@/data/enemyBehaviour.rules"
import { SPLITTER_COPIES } from "@/data/enemyTypes.config"
import { scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { eventEnemiesBy, miniBossesBy } from "@/data/timeline.rules"
import type { Difficulty } from "@/types/stages"
import {
  chestMaterialChance,
  materialDropScales,
  miniChestMaterialChance,
  scrollRankOdds,
} from "@/data/materialDrops.rules"
import { MATERIAL_TIME_RISE } from "@/data/materialDrops.config"
import type { MaterialDropScales, ScrollRank } from "@/types/material"

// Balance lock (SC-006): the exact numbers a fixed random sequence produced before the rules moved.
// Each test also checks how many draws the rule consumed, because the draw order is part of the
// rule: the client and the server must agree on which draw decides what.
//
// Feature 015 T010 ("feature 015: waves replaced by stage time", FR-009, FR-022, FR-044-FR-046):
// a boss chest is rolled by boss index (1, 2, 3) where it was rolled by the wave of its boss
// (10, 20, 30), so a seed's gear, gold and diamonds are the same as before; only the material
// chance changed (it is read at the boss's time and the scales come from the time schedule), so
// the golden material columns were regenerated. The `elite` gear source and the per-wave boss
// count are gone; the small chest of a mini-boss (`rollMiniChestLoot`) replaces the elite drop.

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
  materialDropScales(stageNumber, "normal", factor)

/** Stage time of boss `bossIndex` (1..3) on stage 1; the same on every stage. */
const bossTime = (bossIndex: number): number => bossTimesMs(1)[bossIndex - 1]

const rollChest = (bossIndex: number, rng: Rng, stageNumber = 1): ChestRolls => {
  const { items, gold, diamonds, scrollRank } = rollChestLoot(
    bossIndex,
    rng,
    scalesOf(stageNumber),
    stageNumber
  )
  return { items, gold, diamonds, scrollRank }
}
// Catalog order decides which base a draw picks: floor(draw * 21) (feature 008; it was * 6 before).
const BASE_IDS = Object.keys(ITEM_CATALOG)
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
  it("holds one item on a hit, with the boss's gold and diamonds", () => {
    // boss 1 (gear chance 0.25): gold 20 + 80 + 0.5 * 20 = 110, times 3
    const rng = sequence([0.1, 0.5, 0.0, 0.5, 0.5, ...NO_MATERIALS])

    const rewards = rollChest(1, rng)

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

    const rewards = rollChest(1, rng)

    expect(rewards.items).toEqual([])
    expect(rewards.gold).toBe(330)
    expect(rewards.diamonds).toBe(6)
    expect(rng.consumed()).toBe(9)
  })

  // Replaces "gives at least 1 diamond at wave 1" (the smallest chest is now boss 1, tier 10).
  it("gives 5 diamonds at least on boss 1 and 300 gold at least", () => {
    const rewards = rollChest(1, sequence([0.9, 0, 0, 0, 0, ...NO_MATERIALS]))
    expect(rewards.diamonds).toBe(5) // floor(10 * 0.5 + 0)
    expect(rewards.gold).toBe(300) // round((20 + 80 + 0) * 3)
  })

  it("grows diamonds and gold with the boss index", () => {
    const rewards = rollChest(2, sequence([0.9, 0, 0, 0.5, 0.99, ...NO_MATERIALS]))
    expect(rewards.diamonds).toBe(12) // floor(10 + 0.99 * 3)
    expect(rewards.gold).toBe(570) // round((20 + 160 + 10) * 3)
    const last = rollChest(3, sequence([0.9, 0, 0, 0.3, 0, ...NO_MATERIALS]))
    expect(last.diamonds).toBe(15) // floor(15 + 0)
    expect(last.gold).toBe(798) // round((20 + 240 + 6) * 3), rounded after the multiplier
  })
})

describe("rollChestLoot — scrolls from the budget (feature 012 T014)", () => {
  // Boss chest (feature 013): a gear miss, base, rarity, gold, diamonds; then the scroll hit, the
  // stone, the Purity Stone and (on a hit) the rank.
  const BEFORE_MATERIALS = [0.9, 0, 0, 0.5, 0.5]
  const rollWith = (
    bossIndex: number,
    materialDraws: number[],
    stageNumber = 1,
    factor = 1
  ): { roll: ReturnType<typeof rollChestLoot>; consumed: number } => {
    const rng = sequence([...BEFORE_MATERIALS, ...materialDraws])
    const roll = rollChestLoot(bossIndex, rng, scalesOf(stageNumber, factor), stageNumber)
    return { roll, consumed: rng.consumed() }
  }

  it("hits iff the first draw after the diamonds is below the boss chance, at every boss", () => {
    for (const bossIndex of [1, 2, 3]) {
      const chance = chestMaterialChance(scalesOf(1), "scroll", bossTime(bossIndex), 1)
      expect(chance).toBeGreaterThan(0)
      expect(chance).toBeLessThan(1)
      expect(rollWith(bossIndex, [chance - 1e-9, 0.99, 0.99, 0.5]).roll.scrollRank).not.toBeNull()
      expect(rollWith(bossIndex, [chance, 0.99, 0.99, 0.5]).roll.scrollRank).toBeNull()
    }
  })

  // Replaces "takes bossCount into the material chance" (feature 013 T014): with one boss per
  // boss minute there is no divisor; the chest chance rises with the boss's time instead.
  it("reads the chest chance at the boss time: it rises by MATERIAL_TIME_RISE^f", () => {
    const scales = scalesOf(21)
    const first = chestMaterialChance(scales, "scroll", bossTime(1), 21)
    const last = chestMaterialChance(scales, "scroll", bossTime(3), 21)
    expect(last / first).toBeCloseTo(MATERIAL_TIME_RISE ** (2 / 3), 10)
    const rollFor = (bossIndex: number, scrollDraw: number) =>
      rollChestLoot(
        bossIndex,
        sequence([...BEFORE_MATERIALS, scrollDraw, 0.99, 0.99, 0.5]),
        scales,
        21
      )
    const between = (first + last) / 2
    expect(rollFor(3, between).scrollRank).not.toBeNull()
    expect(rollFor(1, between).scrollRank).toBeNull()
  })

  it("draws the rank last: a miss consumes 3 numbers after the diamonds, a hit 4 (plus the drop option chance, feature 014)", () => {
    for (const bossIndex of [1, 2, 3]) {
      expect(rollWith(bossIndex, [0.99, 0.99, 0.99]).consumed).toBe(5 + 3 + 1)
      expect(rollWith(bossIndex, [0, 0.99, 0.99, 0.5]).consumed).toBe(5 + 4 + 1)
    }
  })

  it("gives each rank at the cumulative edges of the stage's odds (stages 1 and 5)", () => {
    for (const stageNumber of [1, 5]) {
      const odds = scrollRankOdds(stageNumber)
      const lowEdge = odds.low
      const mediumEdge = odds.low + odds.medium
      const highEdge = mediumEdge + odds.high
      const rankAt = (rankDraw: number): ScrollRank | null =>
        rollWith(1, [0, 0.99, 0.99, rankDraw], stageNumber).roll.scrollRank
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
    const bossIndex = 1
    const chanceAtOne = chestMaterialChance(scalesOf(1), "scroll", bossTime(bossIndex), 1)
    const between = chanceAtOne / 2
    expect(rollWith(bossIndex, [between, 0.99, 0.99, 0.5], 1, 1).roll.scrollRank).not.toBeNull()
    expect(rollWith(bossIndex, [between, 0.99, 0.99, 0.5], 1, 0.1).roll.scrollRank).toBeNull()
    for (let draw = 0; draw < 1; draw += 0.01) {
      const atTenth = rollWith(bossIndex, [draw, 0.99, 0.99, 0.5], 1, 0.1).roll.scrollRank
      const atOne = rollWith(bossIndex, [draw, 0.99, 0.99, 0.5], 1, 1).roll.scrollRank
      if (atTenth !== null) expect(atOne).not.toBeNull()
    }
  })

  it("matches the derived chance over 20,000 seeded chests (SC-002)", () => {
    for (const [stageNumber, bossIndex] of [
      [1, 1],
      [5, 3],
    ]) {
      let hits = 0
      for (let chest = 0; chest < 20_000; chest++) {
        const rng = createRng(
          deriveSeed("0123456789abcdef0123456789abcdef", `${bossIndex}:${chest}`)
        ).next
        const roll = rollChestLoot(bossIndex, rng, scalesOf(stageNumber), stageNumber)
        if (roll.scrollRank !== null) hits++
      }
      const chance = chestMaterialChance(
        scalesOf(stageNumber),
        "scroll",
        bossTime(bossIndex),
        stageNumber
      )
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
      1,
      sequence([0.0, 0.5, rarityDraw, 0.5, 0.5, ...NO_MATERIALS]),
      scalesOf(stage),
      stage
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

  it("does not depend on the boss index", () => {
    const at = (bossIndex: number): Rarity | undefined =>
      rollChestLoot(
        bossIndex,
        sequence([0.0, 0.5, 0.5, 0.5, 0.5, ...NO_MATERIALS]),
        { scroll: 0, stone: 0, purity: 0 },
        20
      ).items[0]?.rarity
    expect(at(1)).toBe("rare")
    expect(at(3)).toBe("rare")
    expect(at(6)).toBe("rare")
  })

  it("holds an item in about the gear chance of the boss, over 10,000 seeded chests", () => {
    const chestCount = 10_000
    for (const [stage, bossIndex, allowed] of [
      [1, 1, ["common"]],
      [20, 1, ["rare"]],
      [50, 3, ["epic", "legendary"]],
    ] as const) {
      let withItem = 0
      for (let chest = 0; chest < chestCount; chest++) {
        const rng = createRng(
          deriveSeed("0123456789abcdef0123456789abcdef", `${stage}:${chest}`)
        ).next
        const roll = rollChestLoot(bossIndex, rng, scalesOf(stage), stage)
        expect(roll.items.length).toBeLessThanOrEqual(1)
        if (roll.items.length === 1) {
          withItem++
          expect(allowed as readonly Rarity[]).toContain(roll.items[0].rarity)
        }
      }
      expect(Math.abs(withItem / chestCount - chestGearChance(bossIndex))).toBeLessThan(0.02)
    }
  })
})

// Feature 013 T008 (FR-012, guarding): the below-frontier material factor never touches gear. A chest
// rolled with the same seed, index and stage holds the same item (or none) at factor 1 and 0.1.
describe("rollChestLoot — gear ignores the material factor (FR-012)", () => {
  it("gives the same items at factor 1 and 0.1 over seeds, indices, bosses and stages", () => {
    const seeds = [
      "00000000000000000000000000000001",
      "0123456789abcdef0123456789abcdef",
      "ffffffffffffffffffffffffffffffff",
    ]
    for (const seed of seeds) {
      for (const stage of [1, 20, 50]) {
        for (const bossIndex of [1, 2, 3]) {
          for (let index = 0; index < 20; index++) {
            const rollAt = (factor: number) =>
              rollChestLoot(
                bossIndex,
                createRng(deriveSeed(seed, "chest:" + index)).next,
                scalesOf(stage, factor),
                stage
              )
            expect(
              rollAt(0.1).items,
              `${seed.slice(0, 8)} s${stage} b${bossIndex} i${index}`
            ).toEqual(rollAt(1).items)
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
    const roll = rollChestLoot(1, rng, NO_SCALES, 45)

    expect(roll.items).toEqual([{ baseId: CLOTH_HOOD, rarity: "legendary" }])
    expect(roll.gold).toBe(330) // round((20 + 80 + 0.5 * 20) * 3)
    expect(roll.diamonds).toBe(6) // floor(5 + 0.5 * 3)
    expect(rng.consumed()).toBe(9)
  })

  it("holds an item iff draw 1 is below chestGearChance(bossIndex), and draws the same on a miss", () => {
    for (const bossIndex of [1, 2, 3]) {
      const chance = chestGearChance(bossIndex)
      const hitRng = sequence([chance - 1e-9, 0.5, 0.5, 0.5, 0.5, 0.99, 0.99, 0.99])
      const missRng = sequence([chance, 0.5, 0.5, 0.5, 0.5, 0.99, 0.99, 0.99])
      const hit = rollChestLoot(bossIndex, hitRng, NO_SCALES, 20)
      const miss = rollChestLoot(bossIndex, missRng, NO_SCALES, 20)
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
      const roll = rollChestLoot(1, rng, scales, 1)
      expect(roll.scrollRank).not.toBeNull()
      expect(rng.consumed()).toBe(10)
    }
  })

  it("makes the chest hold one item whatever draw 1 is when forceGear is on (FR-022)", () => {
    const withoutForce = rollChestLoot(
      1,
      sequence([0.99, 0.5, 0.0, 0.5, 0.5, 0.99, 0.99, 0.99]),
      NO_SCALES,
      1
    )
    const forceRng = sequence([0.99, 0.5, 0.0, 0.5, 0.5, 0.99, 0.99, 0.99])
    const forced = rollChestLoot(1, forceRng, NO_SCALES, 1, true)
    expect(withoutForce.items).toEqual([])
    expect(forced.items).toEqual([{ baseId: CLOTH_HOOD, rarity: "common" }])
    expect(forced.gold).toBe(withoutForce.gold)
    expect(forceRng.consumed()).toBe(9)
  })
})

describe("goldForKill", () => {
  const LENGTH = stageLengthMs(1)

  // Replaces the per-wave cases (1.08^(wave - 1)): the gold now rises by 1.08^9 over the stage.
  it("gives 1 at the start of the stage and 2 at the end for a goldValue of 1 (FR-009)", () => {
    expect(goldForKill(1, 1, 0)).toBe(1)
    expect(goldForKill(1, 1, 900_000)).toBe(2) // 1.999
  })

  it.each<[number, number, number]>([
    [4, 0, 4],
    [4, 450_000, 6], // 4 * 1.08^4.5 = 5.66
    [20, LENGTH, 40], // 20 * 1.999
    [200, LENGTH, 400], // 399.8
  ])("goldValue %i at stage time %i gives %i", (goldValue, stageTimeMs, expected) => {
    expect(goldForKill(goldValue, 1, stageTimeMs)).toBe(expected)
  })

  it("is the same on every stage for the same stage time", () => {
    expect(goldForKill(200, 50, 900_000)).toBe(goldForKill(200, 1, 900_000))
  })

  // Feature 011 T013 (research R4): the more-gold bonus multiplies before rounding.
  it("applies the more-gold bonus before rounding", () => {
    expect(goldForKill(4, 1, 900_000, 0.4)).toBe(Math.round(4 * goldTimeScale(1, 900_000) * 1.4))
    expect(goldForKill(4, 1, 900_000, 0)).toBe(goldForKill(4, 1, 900_000))
  })
})

// Feature 016 T017 (FR-016; US3 AS1, AS2): the rewards of the new types.
describe("goldForKill for the new enemy types (feature 016 T017)", () => {
  const END_MS = 900_000

  // [type, gold at 00:00, gold at 15:00 (scale 1.999)]
  it.each<[EnemyArchetype, number, number]>([
    ["swarmer", 0, 0],
    ["shaman", 4, 8],
    ["bomber", 4, 8],
    ["shieldbearer", 6, 12],
    ["splitter", 6, 12],
  ])("%s gives %i gold at 00:00 and %i at 15:00", (archetype, atStart, atEnd) => {
    const goldValue = ENEMY_ARCHETYPE_STATS[archetype].goldValue
    expect(goldForKill(goldValue, 1, 0)).toBe(atStart)
    expect(goldForKill(goldValue, 1, END_MS)).toBe(atEnd)
  })

  it.each([0, 450_000, END_MS])(
    "the three copies' gold sums to one splitter's gold before rounding at %i ms",
    (stageTimeMs) => {
      const splitterGold = ENEMY_ARCHETYPE_STATS.splitter.goldValue
      let copiesScaledGold = 0
      for (let copy = 0; copy < SPLITTER_COPIES; copy++) {
        copiesScaledGold += splitShare(splitterGold, SPLITTER_COPIES, copy) * goldTimeScale(1, stageTimeMs)
      }
      expect(copiesScaledGold).toBeCloseTo(splitterGold * goldTimeScale(1, stageTimeMs), 9)
    }
  )

  it("the three copies' XP sums to the splitter's 5", () => {
    const splitterXp = ENEMY_ARCHETYPE_STATS.splitter.xpValue
    let copiesXp = 0
    for (let copy = 0; copy < SPLITTER_COPIES; copy++) {
      copiesXp += splitShare(splitterXp, SPLITTER_COPIES, copy)
    }
    expect(splitterXp).toBe(5)
    expect(copiesXp).toBe(5)
  })
})

describe("rollGearDrop (feature 013: rarity bands, FR-008; feature 015: regular kills only)", () => {
  // Draw order: base then rarity. The "elite" source is removed (feature 015, FR-022): a
  // mini-boss's small chest rolls its own base and rarity (see rollMiniChestLoot).
  it("rolls a regular drop from the base draw, then the rarity draw of the stage", () => {
    const rare = sequence([0.5, 0.0])
    const uncommon = sequence([0.5, 0.999])

    expect(rollGearDrop(rare, 20)).toEqual({ baseId: CLOTH_HOOD, rarity: "rare" })
    expect(rare.consumed()).toBe(2)
    expect(rollGearDrop(uncommon, 20)).toEqual({
      baseId: CLOTH_HOOD,
      rarity: "uncommon",
    })
  })

  it("rolls only common on stage 3, whatever the draws", () => {
    for (const draw of [0, 0.4, 0.999]) {
      expect(rollGearDrop(sequence([0.5, draw]), 3).rarity).toBe("common")
    }
  })

  it("can pick every base in the catalog", () => {
    const picked = BASE_IDS.map(
      (_, index) => rollGearDrop(sequence([(index + 0.5) / BASE_IDS.length, 0.5]), 1).baseId
    )
    expect(picked).toEqual(BASE_IDS)
  })

  // SC-003: each of the seven slots gets about 1/7 of the gear drops.
  it("drops every slot about one seventh of the time over 20,000 seeded rolls", () => {
    const rolls = 20_000
    const rng = createRng("0123456789abcdef0123456789abcdef").next
    const slotCounts = new Map<EquipSlot, number>()
    for (let roll = 0; roll < rolls; roll++) {
      const slot = ITEM_CATALOG[rollGearDrop(rng, 1).baseId].slot
      slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1)
    }

    for (const slot of EQUIP_SLOTS) {
      const share = (slotCounts.get(slot) ?? 0) / rolls
      expect(Math.abs(share - 1 / 7), slot).toBeLessThanOrEqual(0.01)
    }
  })

  it("is deterministic for the same sequence", () => {
    expect(rollGearDrop(sequence([0.7, 0.2]), 30)).toEqual(rollGearDrop(sequence([0.7, 0.2]), 30))
  })
})

describe("gear drop chances", () => {
  it("keeps today's values", () => {
    expect(GEAR_DROP_CHANCE_REGULAR).toBe(0.01)
    expect(GEAR_DROP_CHANCE_ELITE).toBe(0.05)
  })
})

// Feature 015 T010 (research R9 "Gear"; FR-046): the hard stage's per-kill gear chance factor,
// recomputed here from the schedule, the timeline and the 3 boss chests. Replaces feature 013's
// derivation from the wave tables (reason: "feature 015: waves replaced by stage time").
const LENGTH_MS = stageLengthMs(1)
const BOSS_CHEST_ITEMS = [1, 2, 3].reduce((sum, bossIndex) => sum + chestGearChance(bossIndex), 0)
const regularKills = (stageNumber: number, difficulty: Difficulty): number =>
  scheduledSpawnsBy(stageNumber, difficulty, LENGTH_MS) +
  eventEnemiesBy(stageNumber, difficulty, LENGTH_MS)
/** Gear items of a full run at the given per-kill and mini chest chances. */
const fullRunItems = (
  stageNumber: number,
  difficulty: Difficulty,
  killChance: number,
  miniChance: number
): number =>
  regularKills(stageNumber, difficulty) * killChance +
  miniBossesBy(stageNumber, difficulty, LENGTH_MS) * miniChance +
  BOSS_CHEST_ITEMS
const expectedHardFactor = (stageNumber: number): number => {
  const normalItems = fullRunItems(stageNumber, "normal", 0.01, 0.05)
  const hardWithoutFactor = fullRunItems(stageNumber, "hard", 0.01, 0.05) - BOSS_CHEST_ITEMS
  return (1.5 * normalItems - BOSS_CHEST_ITEMS) / hardWithoutFactor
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

  it("gives a full hard run 1.5 times a full normal run's expected items (SC-006)", () => {
    for (let stage = 1; stage <= 50; stage++) {
      const factor = hardGearChanceFactor(stage)
      const normal = fullRunItems(stage, "normal", 0.01, 0.05)
      const hard = fullRunItems(stage, "hard", 0.01 * factor, 0.05 * factor)
      expect(Math.abs(hard - 1.5 * normal), `stage ${stage}`).toBeLessThan(1e-9)
    }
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
// Feature 015 T010 (reason: "feature 015: waves replaced by stage time"): items, gold and diamonds
// are unchanged for every seed (boss index k replaces wave 10k). Six material columns changed
// (stage 20 and 50 chests: seed 01234567 boss 1 stage 50, bosses 2 and 3 on stages 20 and 50, and
// seed ffffffff boss 3 stage 50) because the chest chance is now read at the boss time from the
// time-schedule scales; they were regenerated from the code. T013 (the refit of the budget curve)
// moved the stage 50 material columns of four of them once more (seed 01234567 bosses 1-3 and
// seed ffffffff boss 3, all on stage 50); regenerated again, items, gold and diamonds unchanged.
// Feature 016 T002 (reason: "feature 016: the caster is replaced by the Shaman"): the 06:00 mix band
// lost the caster, which shifts the expected kill weight of the run and so the chest chance scale.
// One golden changed: seed 01234567 chest 0 boss 3 stage 50 now rolls 1 enhancement stone (was 0).
// Feature 016 T014 (reason: "feature 016: featured types join the mix and a swarmer draw counts as
// 10 slots in the material budget"): the expected kill weight moved again, so the same golden is
// back to 0 enhancement stones (the feature 015 value); nothing else in the table changed.
describe("boss chest golden values (feature 013 T008)", () => {
  const goldenChests: {
    seed: string
    index: number
    /** Boss index 1..3; it was the wave 10 / 20 / 30 before feature 015. */
    bossIndex: number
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 1,
      stage: 50,
      items: [],
      gold: 322,
      diamonds: 7,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      bossIndex: 2,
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
      bossIndex: 2,
      stage: 20,
      items: [{ baseId: "leather_cap", rarity: "rare" }],
      gold: 562,
      diamonds: 12,
      scrollRank: null,
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      bossIndex: 2,
      stage: 50,
      items: [{ baseId: "leather_cap", rarity: "epic" }],
      gold: 562,
      diamonds: 12,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      bossIndex: 3,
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
      bossIndex: 3,
      stage: 20,
      items: [{ baseId: "leather_cap", rarity: "rare" }],
      gold: 802,
      diamonds: 17,
      scrollRank: null,
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 0,
      bossIndex: 3,
      stage: 50,
      items: [{ baseId: "leather_cap", rarity: "epic" }],
      gold: 802,
      diamonds: 17,
      scrollRank: "low",
      stones: 0,
      purity: 1,
    },
    {
      seed: "0123456789abcdef0123456789abcdef",
      index: 1,
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 1,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 2,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
      bossIndex: 3,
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
    it(`seed ${golden.seed.slice(0, 8)} chest ${golden.index} boss ${golden.bossIndex} stage ${golden.stage}`, () => {
      const roll = rollChestLoot(
        golden.bossIndex,
        createRng(deriveSeed(golden.seed, "chest:" + golden.index)).next,
        scalesOf(golden.stage),
        golden.stage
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
  const roll = (bossIndex: number, draws: number[], stageNumber = 1) =>
    rollChestLoot(bossIndex, sequence(draws), scalesOf(stageNumber), stageNumber)

  it("gives an Enhancement Stone iff the draw after the scroll hit is below the boss chance", () => {
    const chance = chestMaterialChance(scalesOf(1), "stone", bossTime(1), 1)
    const hit = roll(1, [...BEFORE_STONES, chance - 1e-9, 0.99])
    const miss = roll(1, [...BEFORE_STONES, chance, 0.99])
    expect(hit.enhancementStones).toBe(1)
    expect(hit.purityStones).toBe(0)
    expect(miss.enhancementStones).toBe(0)
  })

  it("draws the Purity Stone from the next draw, below its own chance", () => {
    const chance = chestMaterialChance(scalesOf(1), "purity", bossTime(1), 1)
    const hit = roll(1, [...BEFORE_STONES, 0.99, chance - 1e-9])
    const miss = roll(1, [...BEFORE_STONES, 0.99, chance])
    expect(hit.purityStones).toBe(1)
    expect(hit.enhancementStones).toBe(0)
    expect(miss.purityStones).toBe(0)
  })

  it("uses the stage's scales", () => {
    const stageFiveChance = chestMaterialChance(scalesOf(5), "stone", bossTime(2), 5)
    const stageOneChance = chestMaterialChance(scalesOf(1), "stone", bossTime(2), 1)
    expect(stageFiveChance).not.toBe(stageOneChance)
    const between = (stageOneChance + stageFiveChance) / 2
    const draws = [...BEFORE_STONES, between, 0.99]
    const higherStage = stageFiveChance > stageOneChance ? 5 : 1
    const lowerStage = higherStage === 5 ? 1 : 5
    expect(roll(2, draws, higherStage).enhancementStones).toBe(1)
    expect(roll(2, draws, lowerStage).enhancementStones).toBe(0)
  })

  it("uses the factor of the run", () => {
    const chance = chestMaterialChance(scalesOf(1), "stone", bossTime(1), 1)
    const draws = [...BEFORE_STONES, chance / 2, 0.99]
    const atFull = rollChestLoot(1, sequence(draws), scalesOf(1, 1), 1)
    const atTenth = rollChestLoot(1, sequence(draws), scalesOf(1, 0.1), 1)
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
    for (const bossIndex of [1, 2, 3]) {
      it(`seed ${seed.slice(0, 8)} boss ${bossIndex} consumes 9 draws, 10 on a scroll hit`, () => {
        for (let index = 0; index < 20; index++) {
          const next = createRng(deriveSeed(seed, "chest:" + index)).next
          let consumed = 0
          const counting: Rng = () => {
            consumed++
            return next()
          }
          const roll = rollChestLoot(bossIndex, counting, scalesOf(1), 1)
          expect(consumed).toBe(roll.scrollRank === null ? 9 : 10)
        }
      })
    }
  }
})

// Feature 013 T006 (guarding, research R4; FR-016, SC-005): the base of every gear drop for fixed
// seeds, captured from the code before feature 013 touched the loot rules. The bases a seed picks
// (feature 015: the "elite" golden lists are removed with the elite gear source, FR-022.)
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
  }

  for (const [key, expectedBases] of Object.entries(goldenBases)) {
    const [seed, kind] = key.split(":")
    it(`seed ${seed.slice(0, 8)} ${kind} labels 0..9`, () => {
      const bases = expectedBases.map(
        (_, index) => rollGearDrop(createRng(deriveSeed(seed, `${kind}:${index}`)).next, 1).baseId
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
    const roll = rollChestLoot(1, counting, scalesOf(1), 1, forceGear)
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

  it("never gives a regular gear drop or a small chest drop options", () => {
    for (let index = 0; index < 2000; index++) {
      const rng = createRng(deriveSeed(SEED, "drop:" + index)).next
      expect(rollGearDrop(rng, 10).dropOptions).toBeUndefined()
      const mini = rollMiniChestLoot(600_000, rng, scalesOf(10), 10, "normal")
      for (const item of mini.items) expect(item.dropOptions).toBeUndefined()
    }
  })
})

// Feature 015 T010 (research R6; FR-022): the small chest of a mini-boss. Draw order: the gear
// chance, the base, the rarity (the stage's elite odds), the gold, the diamonds, the material hit
// (one draw against the summed chance of scroll, stone and purity); only on a hit the kind and,
// on a scroll, the rank.
describe("rollMiniChestLoot (feature 015 T010)", () => {
  const SCALES = scalesOf(20)
  const T = 450_000
  const chanceOf = (kind: "scroll" | "stone" | "purity", t = T): number =>
    miniChestMaterialChance(SCALES, kind, t, 20)
  const summed = (t = T): number =>
    chanceOf("scroll", t) + chanceOf("stone", t) + chanceOf("purity", t)

  it("draws the gear chance, base, rarity, gold, diamonds and the material hit, in that order", () => {
    // gear hit (0.0), base 0.5 (cloth_hood), rarity 0.0 (the newest tier of the stage), gold 0.5,
    // diamonds 0.1 (a hit), material hit 0.99 (a miss).
    const rng = sequence([0.0, 0.5, 0.0, 0.5, 0.1, 0.99])
    const roll = rollMiniChestLoot(T, rng, SCALES, 20, "normal")

    expect(roll.items).toEqual([{ baseId: CLOTH_HOOD, rarity: "rare" }])
    expect(roll.gold).toBe(Math.round(10 * goldTimeScale(20, T) * 2))
    expect(roll.diamonds).toBe(1)
    expect(roll.scrollRank).toBeNull()
    expect(roll.enhancementStones).toBe(0)
    expect(roll.purityStones).toBe(0)
    expect(rng.consumed()).toBe(6)
  })

  it("draws the base and the rarity even on a gear miss", () => {
    const rng = sequence([0.99, 0.5, 0.0, 0.5, 0.9, 0.99])
    const roll = rollMiniChestLoot(T, rng, SCALES, 20, "normal")
    expect(roll.items).toEqual([])
    expect(roll.diamonds).toBe(0)
    expect(rng.consumed()).toBe(6)
  })

  it("holds an item iff draw 1 is below 5% on normal and 5% x the factor on hard", () => {
    const hit = (draw: number, difficulty: Difficulty): number =>
      rollMiniChestLoot(T, sequence([draw, 0.5, 0.0, 0.5, 0.9, 0.99]), SCALES, 20, difficulty).items
        .length
    expect(hit(0.05 - 1e-9, "normal")).toBe(1)
    expect(hit(0.05, "normal")).toBe(0)
    const hardChance = 0.05 * hardGearChanceFactor(20)
    expect(hit(hardChance - 1e-9, "hard")).toBe(1)
    expect(hit(hardChance, "hard")).toBe(0)
  })

  it("rolls the gold as (5 + draw x 10) x the time scale x 2", () => {
    const goldAt = (t: number, draw: number): number =>
      rollMiniChestLoot(t, sequence([0.99, 0.5, 0.0, draw, 0.9, 0.99]), SCALES, 20, "normal").gold
    expect(goldAt(0, 0)).toBe(10)
    expect(goldAt(0, 0.5)).toBe(20)
    expect(goldAt(900_000, 0.5)).toBe(Math.round(10 * goldTimeScale(20, 900_000) * 2))
  })

  it("hits the material iff the draw is below the summed chance, then picks the kind by ratio", () => {
    const total = summed()
    expect(total).toBeGreaterThan(0)
    expect(total).toBeLessThan(1)
    const rollWith = (hitDraw: number, kindDraw: number, rankDraw = 0.5) => {
      const rng = sequence([0.99, 0.5, 0.0, 0.5, 0.9, hitDraw, kindDraw, rankDraw])
      return { roll: rollMiniChestLoot(T, rng, SCALES, 20, "normal"), consumed: rng.consumed() }
    }
    expect(rollWith(total, 0).consumed).toBe(6)
    const scrollShare = chanceOf("scroll") / total
    const stoneShare = chanceOf("stone") / total
    const scroll = rollWith(total - 1e-12, scrollShare - 1e-9)
    expect(scroll.roll.scrollRank).not.toBeNull()
    expect(scroll.consumed).toBe(8)
    const stone = rollWith(total - 1e-12, scrollShare + 1e-9)
    expect([stone.roll.scrollRank, stone.roll.enhancementStones, stone.roll.purityStones]).toEqual([
      null,
      1,
      0,
    ])
    expect(stone.consumed).toBe(7)
    const purity = rollWith(total - 1e-12, scrollShare + stoneShare + 1e-9)
    expect([
      purity.roll.scrollRank,
      purity.roll.enhancementStones,
      purity.roll.purityStones,
    ]).toEqual([null, 0, 1])
    expect(purity.consumed).toBe(7)
  })

  it("reads the material chance at the elite weight and the stage time", () => {
    expect(miniChestMaterialChance(SCALES, "scroll", 900_000, 20)).toBeCloseTo(
      miniChestMaterialChance(SCALES, "scroll", 0, 20) * MATERIAL_TIME_RISE,
      12
    )
  })

  describe("over 200,000 seeds", () => {
    const SEEDS = 200_000
    const SEED = "0123456789abcdef0123456789abcdef"
    const rollMany = (stage: number, difficulty: Difficulty, t: number) => {
      const scales = scalesOf(stage)
      let gear = 0
      let goldSum = 0
      let maxDiamonds = 0
      let maxMaterials = 0
      let optionsSeen = 0
      const rarities: Record<string, number> = {}
      for (let index = 0; index < SEEDS; index++) {
        const roll = rollMiniChestLoot(
          t,
          createRng(deriveSeed(SEED, "miniChest:" + index)).next,
          scales,
          stage,
          difficulty
        )
        gear += roll.items.length
        for (const item of roll.items) {
          rarities[item.rarity] = (rarities[item.rarity] ?? 0) + 1
          if (item.dropOptions) optionsSeen++
        }
        goldSum += roll.gold
        maxDiamonds = Math.max(maxDiamonds, roll.diamonds)
        const materials =
          (roll.scrollRank !== null ? 1 : 0) + roll.enhancementStones + roll.purityStones
        maxMaterials = Math.max(maxMaterials, materials)
      }
      return { gear, goldSum, maxDiamonds, maxMaterials, optionsSeen, rarities }
    }

    it("gives 5% gear on normal, in the stage's elite rarity odds, with a small gold share", () => {
      const result = rollMany(20, "normal", 600_000)
      expect(Math.abs((result.gear / SEEDS) * 100 - 5)).toBeLessThan(0.3)
      const odds = gearRarityOdds("elite", 20)
      for (const rarity of ["uncommon", "rare"] as const) {
        expect(Math.abs((result.rarities[rarity] ?? 0) / result.gear - odds[rarity])).toBeLessThan(
          0.03
        )
      }
      const firstBossChestMeanGold = (20 + 10 * 8 + 10) * 3
      expect(result.goldSum / SEEDS).toBeLessThanOrEqual(firstBossChestMeanGold / 4)
      expect(result.maxDiamonds).toBeLessThanOrEqual(1)
      expect(result.maxMaterials).toBeLessThanOrEqual(1)
      expect(result.optionsSeen).toBe(0)
    })

    it("gives 5% x the factor on hard", () => {
      const result = rollMany(1, "hard", 300_000)
      const expected = 5 * hardGearChanceFactor(1)
      expect(Math.abs((result.gear / SEEDS) * 100 - expected)).toBeLessThan(0.3)
      expect(result.maxMaterials).toBeLessThanOrEqual(1)
    })
  })
})
