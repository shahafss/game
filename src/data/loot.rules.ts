// Loot rules (feature 007, research R2 and R3). Pure: every random draw comes from the `rng`
// parameter, so a seeded caller (the server, or the game with the run's seed) gets the same
// result on both sides. The rules return rolls, never items: the caller creates the items with
// its own ids.
//
// The order of the draws is part of each rule, so the game and the server agree on which draw
// decides what. It is the order the rules had inside LootSystem and GearDropSystem.
import { ITEM_CATALOG } from "@/data/items.catalog"
import { DROP_OPTION_CHANCE, ENHANCEABLE_SLOTS } from "@/data/itemOptions.config"
import { rollItemOptions } from "@/data/itemOptions.rules"
import { CHEST_DROP_COUNT_ODDS } from "@/data/loot.config"
import { gearRarityOdds, rollDropLevel, rollRarityFromOdds } from "@/data/gearRarity.rules"
import type { GearDropSource } from "@/data/gearRarity.rules"
import {
  chestSlotMaterialChances,
  expectedExtraSlots,
  rollScrollRank,
} from "@/data/materialDrops.rules"
import type { ChestKey } from "@/data/materialDrops.rules"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { scheduledSpawnsBy } from "@/data/spawnSchedule.rules"
import { BOSS_COUNT, bossTimesMs, stageLengthMs } from "@/data/stages.config"
import { goldTimeScale } from "@/data/enemies.config"
import { eventEnemiesBy, stageTimeline } from "@/data/timeline.rules"
import type { ItemOption, Rarity } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"
import type { Difficulty } from "@/types/stages"

/** What a drop is, before anyone gave it an id. */
export interface ItemRoll {
  baseId: string
  rarity: Rarity
  /** Upgrade level 0-5 of the piece (feature 026, FR-009). */
  level: number
  /** Permanent options of a chest's gear piece (feature 014); never on a kill drop. */
  dropOptions?: ItemOption[]
}

/** One drop of a chest: a gear piece, or a material (a scroll's id carries its rank). */
export type ChestDrop =
  | { kind: "gear"; item: ItemRoll }
  | { kind: "material"; material: MaterialId }

/**
 * What a chest holds (feature 026, research R8). `drops` has 1-3 entries and the first is always
 * gear; a slot the material factor cut is left out.
 */
export interface ChestRoll {
  drops: ChestDrop[]
  gold: number
  diamonds: number
}

/** 1% drop chance for regular enemies (a mini-boss's chest has its own rolls since feature 026). */
export const GEAR_DROP_CHANCE_REGULAR = 0.01

/** Boss k's chest scales like the old chest of boss minute 10k: tier 10, 20, 30 (research R6). */
export const BOSS_CHEST_TIER_STEP = 10

/**
 * A full hard run's expected gear items divided by a full normal run's (feature 013, research R5;
 * FR-011, SC-005). `hardGearChanceFactor` is derived from it.
 */
export const HARD_GEAR_RUN_MULTIPLIER = 1.5

const catalogKeys = Object.keys(ITEM_CATALOG)

const rollBaseId = (rng: Rng): string => catalogKeys[Math.floor(rng() * catalogKeys.length)]

/** Regular enemies of a full run of the stage: the stream and the timeline's events. */
const fullRunKills = (stageNumber: number, difficulty: Difficulty): number => {
  const length = stageLengthMs(stageNumber)
  return (
    scheduledSpawnsBy(stageNumber, difficulty, length) +
    eventEnemiesBy(stageNumber, difficulty, length)
  )
}

/** The boss time of the chest of boss `bossIndex`; a boss above the last uses the last time. */
const bossTimeOf = (stageNumber: number, bossIndex: number): number =>
  bossTimesMs(stageNumber)[Math.min(Math.max(bossIndex, 1), BOSS_COUNT) - 1]

/**
 * Expected gear pieces of one chest opened at stage time `stageTimeMs` (feature 026, research
 * R6): drop 1 plus the extra slots that are not materials, `1 + E x (1 - q_total)`. It does not
 * depend on the run's material factor: the factor never turns a material slot into gear.
 */
export const expectedChestGear = (
  chest: ChestKey,
  stageNumber: number,
  stageTimeMs: number
): number => {
  const slot = chestSlotMaterialChances(chest.kind, stageNumber, stageTimeMs)
  return 1 + expectedExtraSlots(chest) * (1 - (slot.scroll + slot.stone + slot.purity))
}

/** Expected gear pieces from all the chests of a full run of the stage (mini-boss and boss). */
const expectedRunChestGear = (stageNumber: number, difficulty: Difficulty): number => {
  let total = 0
  for (const event of stageTimeline(stageNumber, difficulty)) {
    if (event.kind === "miniBoss") {
      total += expectedChestGear({ kind: "mini" }, stageNumber, event.startMs)
    }
  }
  bossTimesMs(stageNumber).forEach((bossTime, index) => {
    total += expectedChestGear({ kind: "boss", bossIndex: index + 1 }, stageNumber, bossTime)
  })
  return total
}

const hardFactorByStage = new Map<number, number>()

/**
 * The factor on hard's per-kill gear chance (feature 026, research R6): a full hard run (kills at
 * the factor, plus the same chests as on normal) gives `HARD_GEAR_RUN_MULTIPLIER` times a full
 * normal run's gear. `(1.5 x (Nk + Nc(normal)) - Nc(hard)) / Hk` from the schedule, the timeline
 * and the chest rules (kills k, chests c); in (0, 1) on stages 1-50. Memoized.
 */
export const hardGearChanceFactor = (stageNumber: number): number => {
  let factor = hardFactorByStage.get(stageNumber)
  if (factor === undefined) {
    const normalItems =
      fullRunKills(stageNumber, "normal") * GEAR_DROP_CHANCE_REGULAR +
      expectedRunChestGear(stageNumber, "normal")
    factor =
      (HARD_GEAR_RUN_MULTIPLIER * normalItems - expectedRunChestGear(stageNumber, "hard")) /
      (fullRunKills(stageNumber, "hard") * GEAR_DROP_CHANCE_REGULAR)
    hardFactorByStage.set(stageNumber, factor)
  }
  return factor
}

/** The chance of a kill's gear drop: 1% on normal; on hard times the stage's factor. */
export const gearDropChance = (difficulty: Difficulty, stageNumber: number): number =>
  difficulty === "hard"
    ? GEAR_DROP_CHANCE_REGULAR * hardGearChanceFactor(stageNumber)
    : GEAR_DROP_CHANCE_REGULAR

/** Drop count 1, 2 or 3: one draw against the cumulative odds of the chest's row. */
const rollDropCount = (rng: Rng, odds: readonly [number, number, number]): number => {
  const draw = rng()
  if (draw < odds[0]) return 1
  if (draw < odds[0] + odds[1]) return 2
  return 3
}

/**
 * One gear piece of a chest. Draws: base, rarity (the source's odds), level (the source's upgrade
 * chances), the drop-option chance (always), and only on a hit on an enhanceable slot
 * `rollItemOptions` (`1 + 2 x count` more numbers).
 */
const rollChestGearPiece = (rng: Rng, source: GearDropSource, stageNumber: number): ItemRoll => {
  const baseId = rollBaseId(rng)
  const rarity = rollRarityFromOdds(rng, gearRarityOdds(source, stageNumber))
  const level = rollDropLevel(rng, source)
  const piece: ItemRoll = { baseId, rarity, level }
  const dropOptionDraw = rng()
  if (
    ENHANCEABLE_SLOTS.includes(ITEM_CATALOG[baseId].slot) &&
    dropOptionDraw < DROP_OPTION_CHANCE
  ) {
    piece.dropOptions = rollItemOptions(rng).options
  }
  return piece
}

/**
 * The drops of a chest after its count, gold and diamonds (research R4, R7). Drop 1 is a gear
 * piece. Drops 2-3 draw one slot number `u` against the chest slot's material chances at the
 * run's `materialFactor` `f`: below `q_scroll x f` a scroll, then a stone, then a Purity Stone,
 * then up to `q_total x f` nothing more; from `q_total x f` to `q_total` the slot is empty (the
 * factor cut it), from `q_total` a gear piece. Every non-gear slot (scroll, stone, purity or
 * empty) then draws the scroll rank, used only for a scroll, so the factor never shifts a later
 * draw and the chest's gear is the same at every factor (FR-010, FR-012).
 */
const rollChestDrops = (
  rng: Rng,
  chest: "mini" | "boss",
  dropCount: number,
  stageTimeMs: number,
  materialFactor: number,
  stageNumber: number
): ChestDrop[] => {
  const source: GearDropSource = chest
  const drops: ChestDrop[] = [{ kind: "gear", item: rollChestGearPiece(rng, source, stageNumber) }]
  if (dropCount < 2) return drops
  const slot = chestSlotMaterialChances(chest, stageNumber, stageTimeMs)
  const totalChance = slot.scroll + slot.stone + slot.purity
  const scrollEdge = slot.scroll * materialFactor
  const stoneEdge = scrollEdge + slot.stone * materialFactor
  const purityEdge = stoneEdge + slot.purity * materialFactor
  for (let drop = 2; drop <= dropCount; drop++) {
    const slotDraw = rng()
    if (slotDraw >= totalChance) {
      drops.push({ kind: "gear", item: rollChestGearPiece(rng, source, stageNumber) })
      continue
    }
    const rank = rollScrollRank(rng, stageNumber)
    if (slotDraw < scrollEdge) drops.push({ kind: "material", material: `scroll_${rank}` })
    else if (slotDraw < stoneEdge) drops.push({ kind: "material", material: "enhancement_stone" })
    else if (slotDraw < purityEdge) drops.push({ kind: "material", material: "purity_stone" })
  }
  return drops
}

/**
 * Roll loot for the chest of boss `bossIndex` (feature 026, research R4, R7; FR-006, FR-007,
 * FR-013, FR-015). `bossIndex` is 1..3; a developer chest beyond the stage's bosses is rolled the
 * same way and a boss above the third uses boss 3's drop-count row and stage time (`bossTimesMs`).
 * It scales gold and diamonds like the old tiers 10 / 20 / 30 (`chestTier = BOSS_CHEST_TIER_STEP
 * x bossIndex`).
 *
 * Boss chests are generous: 3x gold multiplier, at least 1 diamond, more for later bosses.
 *
 * Draw order: the drop count (against `CHEST_DROP_COUNT_ODDS.boss`), the gold, the diamonds, then
 * for each drop in order: for drops 2-3 the slot draw and, for a slot that is not gear, the rank
 * draw (see `rollChestDrops`); for a gear piece the base, the rarity (boss odds), the level (boss
 * upgrade chances), the drop-option chance and, on a hit on an enhanceable slot, the options.
 * `materialFactor` is the run's below-frontier factor; it only cuts materials.
 */
export const rollChestLoot = (
  bossIndex: number,
  rng: Rng,
  materialFactor: number,
  stageNumber: number
): ChestRoll => {
  const chestTier = BOSS_CHEST_TIER_STEP * bossIndex
  const dropCount = rollDropCount(
    rng,
    CHEST_DROP_COUNT_ODDS.boss[Math.min(Math.max(bossIndex, 1), BOSS_COUNT) - 1]
  )

  const baseGold = 20 + chestTier * 8 + rng() * 20
  const gold = Math.round(baseGold * 3)

  const diamonds = Math.max(1, Math.floor(chestTier * 0.5 + rng() * 3))

  const drops = rollChestDrops(
    rng,
    "boss",
    dropCount,
    bossTimeOf(stageNumber, bossIndex),
    materialFactor,
    stageNumber
  )
  return { drops, gold, diamonds }
}

/** A mini-boss chest's gold is this share of a base roll (a small share of a boss chest). */
const MINI_CHEST_GOLD_BASE = 5
const MINI_CHEST_GOLD_SPREAD = 10
const MINI_CHEST_GOLD_MULTIPLIER = 2
/** Chance of one diamond in a small chest. */
const MINI_CHEST_DIAMOND_CHANCE = 0.25

/**
 * Roll loot for the small chest of a mini-boss that starts at stage time `stageTimeMs` (feature
 * 026, research R4, R7). Draw order: the drop count (against `CHEST_DROP_COUNT_ODDS.mini`), the
 * gold, the diamond chance, then the drops exactly as `rollChestLoot` draws them, with the mini
 * odds, mini upgrade chances and mini slot chances. At most one diamond. The difficulty does not
 * matter: a hard run opens the same chest.
 */
export const rollMiniChestLoot = (
  stageTimeMs: number,
  rng: Rng,
  materialFactor: number,
  stageNumber: number
): ChestRoll => {
  const dropCount = rollDropCount(rng, CHEST_DROP_COUNT_ODDS.mini)

  const gold = Math.round(
    (MINI_CHEST_GOLD_BASE + rng() * MINI_CHEST_GOLD_SPREAD) *
      goldTimeScale(stageNumber, stageTimeMs) *
      MINI_CHEST_GOLD_MULTIPLIER
  )
  const diamonds = rng() < MINI_CHEST_DIAMOND_CHANCE ? 1 : 0

  const drops = rollChestDrops(rng, "mini", dropCount, stageTimeMs, materialFactor, stageNumber)
  return { drops, gold, diamonds }
}

/** The gear pieces of a chest roll, in drop order. */
export const chestItems = (roll: ChestRoll): ItemRoll[] => {
  const items: ItemRoll[] = []
  for (const drop of roll.drops) if (drop.kind === "gear") items.push(drop.item)
  return items
}

/** The materials of a chest roll as counts (two scrolls of one rank are 2); zeros left out. */
export const chestMaterials = (roll: ChestRoll): MaterialCounts => {
  const counts: MaterialCounts = {}
  for (const drop of roll.drops) {
    if (drop.kind === "material") counts[drop.material] = (counts[drop.material] ?? 0) + 1
  }
  return counts
}

/**
 * One thing a chest spills on the ground (feature 037, research R1): a gear piece, one material
 * unit, the gold pile or the diamond. Gold and diamonds are the raw roll amounts; whoever grants or
 * shows the gold applies the gold bonus (`applyGoldBonus`).
 */
export type ChestPiece =
  | { kind: "gear"; item: ItemRoll }
  | { kind: "material"; material: MaterialId }
  | { kind: "gold"; amount: number }
  | { kind: "diamonds"; amount: number }

/**
 * The pieces of a chest roll (feature 037, research R1): the chest's drops in roll order (each
 * gear piece or material unit is one piece), then the gold (when > 0), then the diamonds (when
 * > 0). A piece's number is its position in this list, so the game and the server give "piece p
 * of chest i" the same meaning without storing anything.
 */
export const chestPieces = (roll: ChestRoll): ChestPiece[] => {
  const pieces: ChestPiece[] = roll.drops.map((drop) =>
    drop.kind === "gear"
      ? { kind: "gear", item: drop.item }
      : { kind: "material", material: drop.material }
  )
  if (roll.gold > 0) pieces.push({ kind: "gold", amount: roll.gold })
  if (roll.diamonds > 0) pieces.push({ kind: "diamonds", amount: roll.diamonds })
  return pieces
}

/**
 * The chest a run's seed gives for a chest identity (feature 026, FR-013; moved from the server's
 * claim service by feature 037, research R2): the stream key `<kind>:<index>`; chest index k of
 * kind `chest` is boss k + 1's chest, and a mini chest is rolled at its mini-boss's stage time
 * `stageTimeMs` (a boss chest ignores it). The game (opening and restore) and the server (claims)
 * call it with the same arguments, so both see the same chest.
 */
export const rollChestByIdentity = (
  seed: string,
  kind: "chest" | "miniChest",
  index: number,
  stageTimeMs: number,
  materialFactor: number,
  stageNumber: number
): ChestRoll => {
  const rng = createRng(deriveSeed(seed, `${kind}:${index}`)).next
  return kind === "chest"
    ? rollChestLoot(index + 1, rng, materialFactor, stageNumber)
    : rollMiniChestLoot(stageTimeMs, rng, materialFactor, stageNumber)
}

/**
 * What a regular kill's gear drop contains, once the chance roll (`gearDropChance`) said it
 * drops. The base is random; the rarity follows the stage's kill odds and the level the kill
 * upgrade chances (feature 026, research R1, R3). Draw order: base, rarity, level (3 draws).
 * Elites no longer drop gear per kill (feature 015,
 * FR-022): a mini-boss's small chest rolls its own gear (`rollMiniChestLoot`).
 */
export const rollGearDrop = (rng: Rng, stageNumber: number): ItemRoll => {
  const baseId = rollBaseId(rng)
  const rarity = rollRarityFromOdds(rng, gearRarityOdds("kill", stageNumber))
  const level = rollDropLevel(rng, "kill")
  return { baseId, rarity, level }
}

/**
 * Tiny gold drop per enemy kill, rising by x1.08^9 over the stage (feature 015, FR-009) -
 * accumulated in RunScene and reported once in `run:ended` (`killGold`) rather than granted on
 * every kill.
 */
export const goldForKill = (
  goldValue: number,
  stageNumber: number,
  stageTimeMs: number,
  goldBonus = 0
): number => Math.round(goldValue * goldTimeScale(stageNumber, stageTimeMs) * (1 + goldBonus))
