import { describe, expect, it } from "vitest"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { createItem } from "@/data/itemFactory"
import { scaleItemStats } from "@/data/characterStats.rules"
import { dismantleBaseGold, dismantleLevelBonus, getUpgradeStep } from "@/data/upgrade.config"
import { applyUpgradeRoll, dismantle } from "@/data/upgrade.rules"
import { scrollMaterialFor } from "@/data/materials.rules"
import { toItemId } from "@/types/ids"
import { STAT_KEYS } from "@/types/character"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { DROP_OPTION_CHANCE, ENHANCEABLE_SLOTS } from "@/data/itemOptions.config"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot, Rarity } from "@/types/item"
// The rules moved from src/game/systems/LootSystem.ts (feature 007 T008). Feature 008 grew the
// catalog from 6 to 21 bases, so the base a given draw picks is floor(draw * 21).
//
// Feature 026 T008 (reason: "feature 026: chests hold 1-3 drops"): the chest sections of this file
// were rewritten for the new chest roll (drop count, gold, diamonds, then one entry per drop); the
// 013/014/015 golden chest tables, the per-chest material tests, `forceGear` and the 5% mini chest
// gear chance are gone with the rules they pinned. The rest (gold for kills, kill gear, the base
// golden values, the +N piece) is unchanged.
import {
  GEAR_DROP_CHANCE_REGULAR,
  chestItems,
  chestMaterials,
  expectedChestGear,
  gearDropChance,
  goldForKill,
  hardGearChanceFactor,
  rollChestLoot,
  rollGearDrop,
  rollMiniChestLoot,
} from "@/data/loot.rules"
import type { ChestRoll } from "@/data/loot.rules"
import { CHEST_DROP_COUNT_ODDS } from "@/data/loot.config"
import { gearRarityOdds, rollDropLevel, rollRarityFromOdds } from "@/data/gearRarity.rules"
import type { GearDropSource } from "@/data/gearRarity.rules"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { ENEMY_ARCHETYPE_STATS, goldTimeScale } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import { splitShare } from "@/data/enemyBehaviour.rules"
import { SPLITTER_COPIES } from "@/data/enemyTypes.config"
import { scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { eventEnemiesBy, stageTimeline } from "@/data/timeline.rules"
import type { Difficulty } from "@/types/stages"
import { chestSlotMaterialChances, rollScrollRank } from "@/data/materialDrops.rules"

// Each rule's tests also check how many draws it consumed, because the draw order is part of the
// rule: the client and the server must agree on which draw decides what.

interface Sequence extends Rng {
  consumed: () => number
}

// Feature 014 T002: a sequence ends with one 0.99 draw, a miss of the 3% drop option chance.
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

/** A scripted rng that throws when it runs dry and counts what it handed out. */
const scripted = (values: number[]): Sequence => {
  let index = 0
  const rng = () => {
    if (index >= values.length) throw new Error("random sequence exhausted")
    return values[index++]
  }
  return Object.assign(rng, { consumed: () => index })
}

// Feature 026 T003 (reason: "feature 026: unlock bands"): a piece's rarity is compared with the
// shared roll of its source on the stage, never with a fixed 013 tier.
const rarityFor = (source: GearDropSource, stage: number, draw: number): Rarity =>
  rollRarityFromOdds(() => draw, gearRarityOdds(source, stage))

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

// ─── Chest rolls (feature 026 T008; FR-006-FR-008, FR-010, FR-012, FR-013, FR-015, SC-001) ─────

const SEEDS = [
  "00000000000000000000000000000001",
  "0123456789abcdef0123456789abcdef",
  "ffffffffffffffffffffffffffffffff",
]

const LENGTH_MS = stageLengthMs(1)
const firstMiniStart = (stage: number): number =>
  stageTimeline(stage, "normal").find((event) => event.kind === "miniBoss")?.startMs ?? 0

type ChestCase =
  | { name: string; kind: "mini" }
  | { name: string; kind: "boss"; bossIndex: 1 | 2 | 3 }

const CHEST_CASES: ChestCase[] = [
  { name: "mini", kind: "mini" },
  { name: "boss 1", kind: "boss", bossIndex: 1 },
  { name: "boss 2", kind: "boss", bossIndex: 2 },
  { name: "boss 3", kind: "boss", bossIndex: 3 },
]

const rollCase = (
  chest: ChestCase,
  rng: Rng,
  factor: number,
  stage: number
): { roll: ChestRoll; stageTimeMs: number } => {
  if (chest.kind === "mini") {
    const stageTimeMs = firstMiniStart(stage)
    return { roll: rollMiniChestLoot(stageTimeMs, rng, factor, stage), stageTimeMs }
  }
  return {
    roll: rollChestLoot(chest.bossIndex, rng, factor, stage),
    stageTimeMs: bossTimesMs(stage)[chest.bossIndex - 1],
  }
}

const chestRng = (seed: string, index: number): Rng =>
  createRng(deriveSeed(seed, "chest:" + index)).next

describe("CHEST_DROP_COUNT_ODDS (feature 026, FR-006)", () => {
  it("is the approved table and every row sums to 1", () => {
    expect(CHEST_DROP_COUNT_ODDS.mini).toEqual([0.7, 0.22, 0.08])
    expect(CHEST_DROP_COUNT_ODDS.boss).toEqual([
      [0.5, 0.35, 0.15],
      [0.3, 0.45, 0.25],
      [0.15, 0.45, 0.4],
    ])
    for (const row of [CHEST_DROP_COUNT_ODDS.mini, ...CHEST_DROP_COUNT_ODDS.boss]) {
      expect(row[0] + row[1] + row[2]).toBeCloseTo(1, 12)
    }
  })
})

describe("rollChestLoot - draw order (feature 026, FR-013; contracts/shared-rules.md)", () => {
  const STAGE = 20
  const slotChances = chestSlotMaterialChances("boss", STAGE, bossTimesMs(STAGE)[0])
  const slotTotal = slotChances.scroll + slotChances.stone + slotChances.purity
  // a gear piece: base (cloth hood), rarity 0, level draw 0.75, option chance miss
  const GEAR_PIECE = [0.5, 0.0, 0.75, 0.99]
  const gearPiece = (rarityDraw = 0.0, levelDraw = 0.75, baseDraw = 0.5) => ({
    kind: "gear" as const,
    item: {
      baseId: BASE_IDS[Math.floor(baseDraw * BASE_IDS.length)],
      rarity: rarityFor("boss", STAGE, rarityDraw),
      level: rollDropLevel(() => levelDraw, "boss"),
    },
  })

  it("draws the drop count, gold and diamonds, then the one gear piece of a one-drop chest", () => {
    const rng = scripted([0.1, 0.5, 0.5, ...GEAR_PIECE])
    const roll = rollChestLoot(1, rng, 1, STAGE)
    expect(rng.consumed()).toBe(7)
    expect(roll.drops).toEqual([gearPiece()])
    // pinned (unchanged by feature 026): gold round((20 + 10k x 8 + draw x 20) x 3), diamonds
    // max(1, floor(5k + draw x 3)) with the tier 10k of the boss
    expect(roll.gold).toBe(Math.round((20 + 10 * 8 + 0.5 * 20) * 3))
    expect(roll.gold).toBe(330)
    expect(roll.diamonds).toBe(6)
  })

  it("pins the gold and diamonds of boss 2 and boss 3 for the same draws", () => {
    const second = rollChestLoot(2, scripted([0.1, 0.5, 0.5, ...GEAR_PIECE]), 1, STAGE)
    expect(second.gold).toBe(570)
    expect(second.diamonds).toBe(11)
    const third = rollChestLoot(3, scripted([0.1, 0.0, 0.0, ...GEAR_PIECE]), 1, STAGE)
    expect(third.gold).toBe(Math.round((20 + 240) * 3))
    expect(third.diamonds).toBe(15)
  })

  it("makes a slot draw for drop 2 and drop 3, and a gear slot draws a full gear piece", () => {
    // count draw 0.99 -> 3 drops on boss 1; slot draws far above the material chances -> gear
    const rng = scripted([
      0.99,
      0.5,
      0.5,
      ...GEAR_PIECE,
      0.9999,
      0.2,
      0.999999,
      0.1,
      0.99,
      0.9999,
      0.8,
      0.5,
      0.99,
      0.99,
    ])
    const roll = rollChestLoot(1, rng, 1, STAGE)
    expect(rng.consumed()).toBe(3 + 4 + 5 + 5)
    expect(roll.drops).toEqual([
      gearPiece(),
      gearPiece(0.999999, 0.1, 0.2),
      gearPiece(0.5, 0.99, 0.8),
    ])
  })

  it("makes a non-gear slot draw its rank right after the slot draw, whatever the slot gives", () => {
    const base = [0.6, 0.5, 0.5, ...GEAR_PIECE]
    // the rank draw is always made; it only matters for a scroll
    const scroll = scripted([...base, slotChances.scroll / 2, 0.999999])
    expect(rollChestLoot(1, scroll, 1, STAGE).drops[1]).toEqual({
      kind: "material",
      material: `scroll_${rollScrollRank(() => 0.999999, STAGE)}`,
    })
    expect(scroll.consumed()).toBe(3 + 4 + 2)

    const stone = scripted([...base, slotChances.scroll + slotChances.stone / 2, 0.1])
    expect(rollChestLoot(1, stone, 1, STAGE).drops[1]).toEqual({
      kind: "material",
      material: "enhancement_stone",
    })
    expect(stone.consumed()).toBe(3 + 4 + 2)

    const purity = scripted([
      ...base,
      slotChances.scroll + slotChances.stone + slotChances.purity / 2,
      0.1,
    ])
    expect(rollChestLoot(1, purity, 1, STAGE).drops[1]).toEqual({
      kind: "material",
      material: "purity_stone",
    })
    expect(purity.consumed()).toBe(3 + 4 + 2)
  })

  it("splits the slot draw into scroll, stone, purity, empty and gear segments at the run's factor", () => {
    const factor = 0.3
    const base = [0.6, 0.5, 0.5, ...GEAR_PIECE]
    const at = (draw: number, materialFactor: number): ChestRoll => {
      const rng = scripted([...base, draw, 0.5, ...GEAR_PIECE])
      return rollChestLoot(1, rng, materialFactor, STAGE)
    }
    const materialOf = (roll: ChestRoll): string | undefined => {
      const drop = roll.drops[1]
      return drop === undefined || drop.kind !== "material" ? undefined : drop.material
    }
    // inside the empty segment [q_total x f, q_total): a material at factor 1, nothing at 0.3
    const emptyDraw = (slotTotal * factor + slotTotal) / 2
    expect(at(emptyDraw, 1).drops).toHaveLength(2)
    expect(materialOf(at(emptyDraw, 1))).toBeDefined()
    expect(at(emptyDraw, factor).drops).toHaveLength(1)
    // the cut never turns a material into gear
    const justBelowTotal = slotTotal - 1e-9
    expect(at(justBelowTotal, factor).drops).toHaveLength(1)
    expect(materialOf(at(justBelowTotal, 1))).toBe("purity_stone")
    // at or above q_total the slot is gear at every factor
    for (const materialFactor of [1, factor]) {
      const rng = scripted([...base, slotTotal, ...GEAR_PIECE])
      const roll = rollChestLoot(1, rng, materialFactor, STAGE)
      expect(roll.drops[1].kind).toBe("gear")
      expect(rng.consumed()).toBe(3 + 4 + 1 + 4)
    }
    // segment edges scale with the factor: a scroll at q_scroll x f - e, a stone just above
    expect(materialOf(at(slotChances.scroll * factor - 1e-9, factor))).toMatch(/^scroll_/)
    expect(materialOf(at(slotChances.scroll * factor + 1e-9, factor))).toBe("enhancement_stone")
    // an empty slot still draws its rank, so the chest reads the same numbers as at factor 1
    const emptyRng = scripted([...base, emptyDraw, 0.5])
    rollChestLoot(1, emptyRng, factor, STAGE)
    expect(emptyRng.consumed()).toBe(3 + 4 + 2)
  })

  it("never empties a slot at factor 1", () => {
    const base = [0.6, 0.5, 0.5, ...GEAR_PIECE]
    for (const draw of [0, slotTotal / 3, slotTotal - 1e-9]) {
      const roll = rollChestLoot(1, scripted([...base, draw, 0.5]), 1, STAGE)
      expect(roll.drops).toHaveLength(2)
    }
  })

  it("rolls the piece's own odds, level chances and option chance for each gear piece", () => {
    const piece = (rarityDraw: number, levelDraw: number) => [0.5, rarityDraw, levelDraw, 0.99]
    const roll = rollChestLoot(
      1,
      scripted([0.6, 0.5, 0.5, ...piece(0.0, 0.0), 0.9999, ...piece(0.5, 0.9)]),
      1,
      41
    )
    const [first, second] = roll.drops
    expect(first).toEqual({
      kind: "gear",
      item: { baseId: CLOTH_HOOD, rarity: rarityFor("boss", 41, 0.0), level: 0 },
    })
    expect(second).toEqual({
      kind: "gear",
      item: {
        baseId: CLOTH_HOOD,
        rarity: rarityFor("boss", 41, 0.5),
        level: rollDropLevel(() => 0.9, "boss"),
      },
    })
    expect(rollDropLevel(() => 0.9, "boss")).toBeGreaterThan(0)
  })

  it("lets every gear piece roll its own 3% drop options, on enhanceable slots only", () => {
    const enhanceableBase = BASE_IDS.findIndex((baseId) =>
      ENHANCEABLE_SLOTS.includes(ITEM_CATALOG[baseId].slot)
    )
    const baseDraw = (enhanceableBase + 0.5) / BASE_IDS.length
    // option chance hit (0.0) -> rollItemOptions: count 0.0 (1 option), kind 0.0, value 0.0
    const withOptions = [baseDraw, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    const rng = scripted([
      0.99,
      0.5,
      0.5,
      ...withOptions,
      0.9999,
      ...withOptions,
      0.9999,
      ...withOptions,
    ])
    const roll = rollChestLoot(1, rng, 1, STAGE)
    expect(rng.consumed()).toBe(3 + 7 + 8 + 8)
    expect(roll.drops).toHaveLength(3)
    for (const drop of roll.drops) {
      expect(drop.kind).toBe("gear")
      if (drop.kind === "gear") expect(drop.item.dropOptions).toHaveLength(1)
    }
    expect(DROP_OPTION_CHANCE).toBe(0.03)
    // a miss draws the chance and nothing more
    const miss = scripted([0.1, 0.5, 0.5, baseDraw, 0.0, 0.0, 0.03])
    const missRoll = rollChestLoot(1, miss, 1, STAGE)
    expect(miss.consumed()).toBe(7)
    expect(missRoll.drops[0].kind === "gear" && missRoll.drops[0].item.dropOptions).toBeFalsy()
  })

  it("rolls a boss index above 3 with boss 3's drop count row and boss 3's time", () => {
    const stage = 30
    const slot = chestSlotMaterialChances("boss", stage, bossTimesMs(stage)[2])
    const draws = (): number[] => [0.4, 0.5, 0.5, ...GEAR_PIECE, slot.scroll / 2, 0.5]
    const third = rollChestLoot(3, scripted(draws()), 1, stage)
    const fourth = rollChestLoot(4, scripted(draws()), 1, stage)
    const first = rollChestLoot(1, scripted(draws().slice(0, 7)), 1, stage)
    expect(third.drops).toHaveLength(2)
    expect(fourth.drops).toEqual(third.drops)
    // boss 1 reads its own row: 0.4 is one drop
    expect(first.drops).toHaveLength(1)
    expect(fourth.gold).toBeGreaterThan(third.gold)
  })

  it("has no forceGear parameter and always makes drop 1 a gear piece (FR-015)", () => {
    expect(rollChestLoot.length).toBe(4)
    expect(rollMiniChestLoot.length).toBe(4)
    for (let index = 0; index < 500; index++) {
      for (const chest of CHEST_CASES) {
        const { roll } = rollCase(chest, chestRng(SEEDS[1], index), 1, 20)
        expect(roll.drops[0].kind, `${chest.name} #${index}`).toBe("gear")
      }
    }
  })
})

describe("rollMiniChestLoot - draw order (feature 026, FR-013)", () => {
  const STAGE = 12
  const START = firstMiniStart(STAGE)
  const GEAR_PIECE = [0.5, 0.0, 0.75, 0.99]

  it("draws the drop count, gold and the diamond chance, then the drops as a boss chest does", () => {
    const rng = scripted([0.1, 0.5, 0.1, ...GEAR_PIECE])
    const roll = rollMiniChestLoot(START, rng, 1, STAGE)
    expect(rng.consumed()).toBe(7)
    // pinned (unchanged by feature 026): (5 + draw x 10) x time scale x 2, one diamond below 0.25
    expect(roll.gold).toBe(Math.round(10 * goldTimeScale(STAGE, START) * 2))
    expect(roll.diamonds).toBe(1)
    expect(
      rollMiniChestLoot(START, scripted([0.1, 0.5, 0.25, ...GEAR_PIECE]), 1, STAGE).diamonds
    ).toBe(0)
    expect(roll.drops).toEqual([
      {
        kind: "gear",
        item: {
          baseId: CLOTH_HOOD,
          rarity: rarityFor("mini", STAGE, 0.0),
          level: rollDropLevel(() => 0.75, "mini"),
        },
      },
    ])
  })

  it("reads the mini chest's slot chances at the mini-boss's start time", () => {
    const slot = chestSlotMaterialChances("mini", STAGE, START)
    const base = [0.75, 0.5, 0.9, ...GEAR_PIECE]
    const roll = rollMiniChestLoot(START, scripted([...base, slot.scroll / 2, 0.0]), 1, STAGE)
    expect(roll.drops).toHaveLength(2)
    expect(roll.drops[1]).toEqual({ kind: "material", material: "scroll_low" })
    const gear = rollMiniChestLoot(
      START,
      scripted([...base, slot.scroll + slot.stone + slot.purity, ...GEAR_PIECE]),
      1,
      STAGE
    )
    expect(gear.drops[1].kind).toBe("gear")
  })
})

describe("replay rule: a lower material factor only cuts materials (feature 026, FR-010, FR-012)", () => {
  const gearOf = (roll: ChestRoll) => chestItems(roll)

  it("keeps every gear piece (base, rarity, level, options) and its order at factor 0.3", () => {
    for (const stage of [1, 15, 50]) {
      for (const chest of CHEST_CASES) {
        for (let index = 0; index < 2_000; index++) {
          const seed = SEEDS[index % SEEDS.length]
          const full = rollCase(chest, chestRng(seed, index), 1, stage).roll
          const cut = rollCase(chest, chestRng(seed, index), 0.3, stage).roll
          expect(gearOf(cut), `${chest.name} s${stage} #${index}`).toEqual(gearOf(full))
          expect(cut.gold).toBe(full.gold)
          expect(cut.diamonds).toBe(full.diamonds)
          const fullMaterials = chestMaterials(full)
          const cutMaterials = chestMaterials(cut)
          let fullCount = 0
          let cutCount = 0
          for (const count of Object.values(fullMaterials)) fullCount += count ?? 0
          for (const count of Object.values(cutMaterials)) cutCount += count ?? 0
          expect(cutCount).toBeLessThanOrEqual(fullCount)
        }
      }
    }
  }, 120_000)

  it("keeps drop 3's piece when drop 2 is a scroll at factor 1 and a stone or empty at 0.3", () => {
    const stage = 20
    const slot = chestSlotMaterialChances("boss", stage, bossTimesMs(stage)[2])
    // a slot draw that is a scroll at factor 1 and not a scroll at 0.3
    const slotDraw = slot.scroll * 0.9
    const script = [
      0.99,
      0.5,
      0.5,
      0.5,
      0.0,
      0.75,
      0.99,
      slotDraw,
      0.5,
      0.9999,
      0.3,
      0.6,
      0.2,
      0.99,
    ]
    const full = rollChestLoot(3, scripted(script), 1, stage)
    const cut = rollChestLoot(3, scripted(script), 0.3, stage)
    expect(full.drops[1]).toEqual({ kind: "material", material: "scroll_low" })
    expect(full.drops[2].kind).toBe("gear")
    expect(cut.drops).toHaveLength(2)
    expect(cut.drops[1]).toEqual(full.drops[2])
    expect(chestItems(cut)).toEqual(chestItems(full))
  })
})

describe("chest samples (feature 026, SC-001)", () => {
  const SAMPLE = 20_000
  const STAGES = [1, 10, 15, 25, 30, 41, 50]

  it("holds 1-3 drops, always at least one gear piece, in the table's shares at factor 1", () => {
    for (const chest of CHEST_CASES) {
      const row =
        chest.kind === "mini"
          ? CHEST_DROP_COUNT_ODDS.mini
          : CHEST_DROP_COUNT_ODDS.boss[chest.bossIndex - 1]
      for (const stage of STAGES) {
        const counts = [0, 0, 0, 0]
        for (let index = 0; index < SAMPLE; index++) {
          const { roll } = rollCase(chest, chestRng(SEEDS[stage % SEEDS.length], index), 1, stage)
          expect(roll.drops.length).toBeGreaterThanOrEqual(1)
          expect(roll.drops.length).toBeLessThanOrEqual(3)
          if (chestItems(roll).length < 1) throw new Error(`${chest.name} s${stage} has no gear`)
          counts[roll.drops.length]++
        }
        for (let size = 1; size <= 3; size++) {
          expect(
            Math.abs(counts[size] / SAMPLE - row[size - 1]),
            `${chest.name} s${stage} ${size} drops`
          ).toBeLessThan(0.01)
        }
      }
    }
  }, 120_000)

  it("rolls boss pieces by the boss odds and level chances, mini pieces by the mini ones", () => {
    const stage = 30
    for (const [chest, source] of [
      [CHEST_CASES[0], "mini"],
      [CHEST_CASES[3], "boss"],
    ] as const) {
      const odds = gearRarityOdds(source, stage)
      let upgraded = 0
      let pieces = 0
      const rarities: Record<Rarity, number> = {
        common: 0,
        uncommon: 0,
        rare: 0,
        epic: 0,
        legendary: 0,
      }
      for (let index = 0; index < SAMPLE; index++) {
        for (const item of chestItems(rollCase(chest, chestRng(SEEDS[0], index), 1, stage).roll)) {
          pieces++
          rarities[item.rarity]++
          if (item.level > 0) upgraded++
        }
      }
      expect(Math.abs(rarities.epic / pieces - odds.epic), source).toBeLessThan(0.015)
      expect(Math.abs(upgraded / pieces - (source === "mini" ? 0.5 : 0.8)), source).toBeLessThan(
        0.015
      )
    }
  }, 60_000)

  it("gives 3% of the gear pieces on enhanceable slots drop options", () => {
    let eligible = 0
    let withOptions = 0
    for (let index = 0; index < 60_000; index++) {
      for (const item of chestItems(rollChestLoot(3, chestRng(SEEDS[2], index), 1, 20))) {
        if (!ENHANCEABLE_SLOTS.includes(ITEM_CATALOG[item.baseId].slot)) {
          expect(item.dropOptions).toBeUndefined()
          continue
        }
        eligible++
        if (item.dropOptions !== undefined) withOptions++
      }
    }
    expect(Math.abs(withOptions / eligible - DROP_OPTION_CHANCE)).toBeLessThan(0.003)
  }, 60_000)
})

describe("chestItems and chestMaterials (feature 026)", () => {
  const piece = (baseId: string, level = 0) => ({
    kind: "gear" as const,
    item: { baseId, rarity: "rare" as const, level },
  })

  it("lists the gear pieces in order and counts materials, leaving zeros out", () => {
    const roll: ChestRoll = {
      gold: 1,
      diamonds: 1,
      drops: [
        piece("dex_sword", 2),
        { kind: "material", material: "scroll_low" },
        { kind: "material", material: "scroll_low" },
        piece("dex_bow"),
      ],
    }
    expect(chestItems(roll).map((item) => item.baseId)).toEqual(["dex_sword", "dex_bow"])
    expect(chestItems(roll)[0].level).toBe(2)
    expect(chestMaterials(roll)).toEqual({ scroll_low: 2 })
  })

  it("maps scrolls by rank and the stones to their ids", () => {
    const roll: ChestRoll = {
      gold: 1,
      diamonds: 1,
      drops: [
        piece("dex_sword"),
        { kind: "material", material: "scroll_highest" },
        { kind: "material", material: "enhancement_stone" },
      ],
    }
    expect(chestMaterials(roll)).toEqual({ scroll_highest: 1, enhancement_stone: 1 })
    expect(chestMaterials({ gold: 0, diamonds: 0, drops: [piece("dex_sword")] })).toEqual({})
  })
})

// ─── Gear amounts and the hard kill factor (feature 026 T009; FR-011, FR-012, SC-005) ─────────

describe("gear drop chances", () => {
  it("keeps the regular chance and has no elite chance", () => {
    expect(GEAR_DROP_CHANCE_REGULAR).toBe(0.01)
  })
})

const regularKills = (stageNumber: number, difficulty: Difficulty): number =>
  scheduledSpawnsBy(stageNumber, difficulty, LENGTH_MS) +
  eventEnemiesBy(stageNumber, difficulty, LENGTH_MS)

/** E_c x (1 - q_total) + 1, rebuilt here from the table and the slot chances. */
const chestGearByHand = (kind: "mini" | "boss", bossIndex: number, stage: number, t: number) => {
  const row =
    kind === "mini" ? CHEST_DROP_COUNT_ODDS.mini : CHEST_DROP_COUNT_ODDS.boss[bossIndex - 1]
  const slot = chestSlotMaterialChances(kind, stage, t)
  return 1 + (row[1] + 2 * row[2]) * (1 - slot.scroll - slot.stone - slot.purity)
}

/** Expected gear pieces of the chests of a full run (the chests are the same on both difficulties). */
const fullRunChestGear = (stage: number, difficulty: Difficulty): number => {
  let total = 0
  for (const event of stageTimeline(stage, difficulty)) {
    if (event.kind === "miniBoss") total += chestGearByHand("mini", 0, stage, event.startMs)
  }
  bossTimesMs(stage).forEach((bossTime, index) => {
    total += chestGearByHand("boss", index + 1, stage, bossTime)
  })
  return total
}

describe("expectedChestGear (feature 026 T009)", () => {
  it("is 1 + E x (1 - q_total) for mini and boss chests", () => {
    for (const stage of [1, 15, 50]) {
      expect(expectedChestGear({ kind: "mini" }, stage, firstMiniStart(stage))).toBeCloseTo(
        chestGearByHand("mini", 0, stage, firstMiniStart(stage)),
        12
      )
      for (const bossIndex of [1, 2, 3]) {
        const time = bossTimesMs(stage)[bossIndex - 1]
        expect(expectedChestGear({ kind: "boss", bossIndex }, stage, time)).toBeCloseTo(
          chestGearByHand("boss", bossIndex, stage, time),
          12
        )
      }
    }
  })

  it("matches the mean gear count of 20,000 seeded chests within 2%", () => {
    for (const stage of [1, 30, 50]) {
      for (const chest of CHEST_CASES) {
        let gear = 0
        for (let index = 0; index < 20_000; index++) {
          gear += chestItems(rollCase(chest, chestRng(SEEDS[1], index), 1, stage).roll).length
        }
        const time =
          chest.kind === "mini" ? firstMiniStart(stage) : bossTimesMs(stage)[chest.bossIndex - 1]
        const expected = expectedChestGear(
          chest.kind === "mini" ? { kind: "mini" } : { kind: "boss", bossIndex: chest.bossIndex },
          stage,
          time
        )
        expect(Math.abs(gear / 20_000 / expected - 1), `${chest.name} s${stage}`).toBeLessThan(0.02)
      }
    }
  }, 120_000)
})

describe("hardGearChanceFactor and gearDropChance (feature 026 T009; FR-011, SC-005)", () => {
  const expectedHardFactor = (stage: number): number => {
    const normal = regularKills(stage, "normal") * 0.01 + fullRunChestGear(stage, "normal")
    return (1.5 * normal - fullRunChestGear(stage, "hard")) / (regularKills(stage, "hard") * 0.01)
  }

  it("is derived from the chest gear: (1.5 x (N_kill + N_chest) - N_chest(hard)) / (kills x 0.01)", () => {
    for (let stage = 1; stage <= 50; stage++) {
      const factor = hardGearChanceFactor(stage)
      expect(factor).toBeGreaterThan(0)
      expect(factor).toBeLessThan(1)
      expect(Math.abs(factor - expectedHardFactor(stage)), `stage ${stage}`).toBeLessThan(1e-12)
    }
  })

  it("equals research R6 on stages 1, 10, 30 and 50 (within 0.001)", () => {
    expect(Math.abs(hardGearChanceFactor(1) - 0.758)).toBeLessThan(0.001)
    expect(Math.abs(hardGearChanceFactor(10) - 0.704)).toBeLessThan(0.001)
    expect(Math.abs(hardGearChanceFactor(30) - 0.668)).toBeLessThan(0.001)
    expect(Math.abs(hardGearChanceFactor(50) - 0.663)).toBeLessThan(0.001)
  })

  it("gives a full hard run 1.5 times a full normal run's expected gear on every stage (SC-005)", () => {
    for (let stage = 1; stage <= 50; stage++) {
      const normal =
        regularKills(stage, "normal") * gearDropChance("normal", stage) +
        fullRunChestGear(stage, "normal")
      const hard =
        regularKills(stage, "hard") * gearDropChance("hard", stage) +
        fullRunChestGear(stage, "hard")
      expect(Math.abs(hard / (1.5 * normal) - 1), `stage ${stage}`).toBeLessThan(0.01)
    }
  })

  it("is memoized per stage", () => {
    expect(hardGearChanceFactor(12)).toBe(hardGearChanceFactor(12))
  })

  it("gives 1% on normal on every stage and 1% x the factor on hard", () => {
    for (const stage of [1, 5, 20, 41, 50]) {
      expect(gearDropChance("normal", stage)).toBe(0.01)
      expect(gearDropChance("hard", stage)).toBe(0.01 * hardGearChanceFactor(stage))
    }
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
        copiesScaledGold +=
          splitShare(splitterGold, SPLITTER_COPIES, copy) * goldTimeScale(1, stageTimeMs)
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
  // Draw order (feature 026, FR-013): base, rarity (kill odds), level (kill). The "elite" source is
  // removed (feature 015, FR-022): a mini-boss's small chest rolls its own gear.
  // feature 026: the roll has a third draw, the level.
  it("rolls a regular drop from the base draw, the rarity draw of the stage, then the level draw", () => {
    const rare = sequence([0.5, 0.0, 0.0])
    const uncommon = sequence([0.5, 0.999, 0.999999])

    expect(rollGearDrop(rare, 20)).toEqual({
      baseId: CLOTH_HOOD,
      rarity: rarityFor("kill", 20, 0.0),
      level: 0,
    })
    expect(rarityFor("kill", 20, 0.0)).toBe("rare")
    expect(rare.consumed()).toBe(3)
    expect(rollGearDrop(uncommon, 20)).toEqual({
      baseId: CLOTH_HOOD,
      rarity: rarityFor("kill", 20, 0.999),
      level: 5,
    })
  })

  it("draws exactly 3 numbers: base, rarity, level in that order (feature 026, FR-013)", () => {
    const draws: number[] = []
    const scripted = [0.5, 0.0, 0.75]
    const rng = () => {
      const draw = scripted[draws.length]
      draws.push(draw)
      return draw
    }
    const roll = rollGearDrop(rng, 20)
    expect(draws).toHaveLength(3)
    expect(roll.baseId).toBe(CLOTH_HOOD)
    expect(roll.rarity).toBe(rarityFor("kill", 20, 0.0))
    expect(roll.level).toBe(rollDropLevel(() => 0.75, "kill"))
  })

  it("rolls only common and uncommon on stage 3, by the kill odds (feature 026)", () => {
    for (const draw of [0, 0.4, 0.999]) {
      const rarity = rollGearDrop(sequence([0.5, draw]), 3).rarity
      expect(rarity).toBe(rarityFor("kill", 3, draw))
      expect(["common", "uncommon"]).toContain(rarity)
    }
  })

  it("can pick every base in the catalog", () => {
    const picked = BASE_IDS.map(
      (_, index) => rollGearDrop(sequence([(index + 0.5) / BASE_IDS.length, 0.5, 0.5]), 1).baseId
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
    expect(rollGearDrop(sequence([0.7, 0.2, 0.9]), 30)).toEqual(
      rollGearDrop(sequence([0.7, 0.2, 0.9]), 30)
    )
  })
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

// Feature 026 T005 (FR-009, FR-013, FR-014; research R3, R7): a dropped +N piece is an ordinary +N
// item - stats, upgrade path and dismantle value already read `level`.
describe("a dropped +N piece (feature 026 T005)", () => {
  const ONE_BASE_PER_SLOT: string[] = EQUIP_SLOTS.map(
    (slot) =>
      Object.keys(ITEM_CATALOG).find((baseId) => ITEM_CATALOG[baseId].slot === slot) as string
  )

  it("has the level, no invested diamonds and the +N stat factor", () => {
    for (const baseId of ONE_BASE_PER_SLOT) {
      for (let level = 1; level <= 5; level++) {
        const item = createItem({ id: toItemId("drop"), baseId, rarity: "rare", level })
        expect(item.level).toBe(level)
        expect(item.investedDiamonds).toBe(0)
        const plain = scaleItemStats(createItem({ id: toItemId("plain"), baseId, rarity: "rare" }))
        const scaled = scaleItemStats(item)
        for (const key of STAT_KEYS) {
          const base = item.baseStats[key]
          if (typeof base !== "number") continue
          expect(scaled[key], `${baseId} +${level} ${key}`).toBe(
            Math.round(base * (1 + 0.1 * level) * 100) / 100
          )
          expect(plain[key]).toBe(base)
        }
      }
    }
  })

  // feature 026 T014: compares the whole step the anvil rule gives (costs, scroll count and rank,
  // odds through the outcomes of the same rolls), not only the target level
  it("offers the +N to +N+1 anvil step like any +N item", () => {
    for (const baseId of ONE_BASE_PER_SLOT) {
      for (let level = 1; level <= 5; level++) {
        const dropped = createItem({ id: toItemId("drop"), baseId, rarity: "rare", level })
        // an item that reached +N at the anvil: same level, diamonds already invested
        const upgraded = { ...dropped, investedDiamonds: 120 }
        const step = getUpgradeStep(level)
        expect(step, `+${level}`).not.toBeNull()
        expect(step?.targetLevel).toBe(level + 1)
        // success, failure without a level drop, failure with a level drop
        const edge = step?.successChance ?? 0
        for (const [successRoll, dropRoll] of [
          [0, 0],
          [edge - 1e-9, 0],
          [edge, 0],
          [0.999999, 0.999999],
          [0.999999, 0],
        ]) {
          const fromDrop = applyUpgradeRoll(dropped, successRoll, dropRoll)
          const fromAnvil = applyUpgradeRoll(upgraded, successRoll, dropRoll)
          expect(fromDrop.spent, `${baseId} +${level}`).toEqual(fromAnvil.spent)
          expect(fromDrop.success).toBe(fromAnvil.success)
          expect(fromDrop.leveledDown).toBe(fromAnvil.leveledDown)
          expect(fromDrop.item.level).toBe(fromAnvil.item.level)
        }
        const cost = applyUpgradeRoll(dropped, 0, 0).spent
        expect(cost).toEqual({
          gold: step?.gold,
          diamonds: step?.diamonds,
          scrolls: step?.scrolls,
          scrollMaterial: scrollMaterialFor("rare"),
        })
      }
    }
  })

  it("dismantles for the rarity's gold plus the level bonus and no diamonds", () => {
    for (let level = 1; level <= 5; level++) {
      const item = createItem({
        id: toItemId("drop"),
        baseId: ONE_BASE_PER_SLOT[0],
        rarity: "epic",
        level,
      })
      expect(dismantle(item)).toEqual({
        gold: dismantleBaseGold("epic") + dismantleLevelBonus(level),
        diamonds: 0,
      })
    }
  })
})
