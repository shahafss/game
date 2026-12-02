import type { Difficulty } from "@/types/stages"
import type { EnemySnapshot } from "@/types/save"
import { bossTimesMs, stageLengthMs } from "@/data/stages.config"

// Feature 015 T008 (research R2): enemy types and their strength. Renamed from the old
// per-stage spawn config; enemy strength now rises with stage time.

// Feature 016 T002 (research R1; FR-001, FR-002): the old ranged type is replaced by the Shaman and four
// more special types are added.

/** The types that start on later stages (FR-011), in start-stage order. */
export type SpecialArchetype = "swarmer" | "shaman" | "bomber" | "shieldbearer" | "splitter"

/** The types of the regular stream: bosses and mini-bosses are placed by the timeline, never drawn. */
export type RegularArchetype = "grunt" | "runner" | "brute" | SpecialArchetype

/**
 * Every enemy type. The splitter copy is a regular enemy (pooled, saved in the snapshot) that the
 * stream never draws, so it is here and not in `RegularArchetype`.
 */
export type EnemyArchetype = RegularArchetype | "splitterCopy" | "elite" | "boss"

/**
 * The enemies whose kill rolls materials (feature 026, FR-010): every type but the mini-boss
 * (`elite`) and the boss, whose chests roll per slot. The splitter copy is included.
 */
export type KillMaterialArchetype = Exclude<EnemyArchetype, "elite" | "boss">

/** Special types in start-stage order. */
export const SPECIAL_ARCHETYPES: readonly SpecialArchetype[] = [
  "swarmer",
  "shaman",
  "bomber",
  "shieldbearer",
  "splitter",
]

export const REGULAR_ARCHETYPES: readonly RegularArchetype[] = [
  "grunt",
  "runner",
  "brute",
  ...SPECIAL_ARCHETYPES,
]

/** Every type; the snapshot validator reads it. */
export const ENEMY_ARCHETYPES: readonly EnemyArchetype[] = [
  ...REGULAR_ARCHETYPES,
  "splitterCopy",
  "elite",
  "boss",
]

// Feature 013 (research R2). Per-stage scaling; all named so the Phase D retune changes only these.
/** Regular quantity grows 4% of stage 1's per stage... */
export const STAGE_COUNT_GROWTH = 0.04
/** ...up to x2.5 (reached at stage 39). */
export const STAGE_COUNT_CAP = 2.5
/**
 * Feature 026 T002 (FR-019, research R2): the balance tier is the gear tier the enemy HP and the
 * combat reference hero are fitted to. It is separate from the drop bands, which can change
 * without moving enemy toughness.
 */
export type BalanceTier = "common" | "uncommon" | "rare" | "epic"

/** The first stage of each balance tier. */
export const BALANCE_TIER_ENTRY_STAGE: Readonly<Record<BalanceTier, number>> = {
  common: 1,
  uncommon: 8,
  rare: 15,
  epic: 30,
}

const BALANCE_TIERS: readonly BalanceTier[] = ["common", "uncommon", "rare", "epic"]

/** The highest balance tier whose entry stage is at or below the stage. */
export const balanceTier = (stageNumber: number): BalanceTier => {
  let newest: BalanceTier = "common"
  for (const tier of BALANCE_TIERS) {
    if (stageNumber >= BALANCE_TIER_ENTRY_STAGE[tier]) newest = tier
  }
  return newest
}

/**
 * Feature 016 T022 (research R2; FR-024, FR-026): enemy HP follows the gear. The band-geared hero
 * (a full set of the balance tier's gear at +0; the balance tier table, not the drop bands of
 * feature 026) jumps in power at each balance-tier entry, so HP grows per tier and steps up at
 * each tier entry. Fitted by a search over the time-to-kill model
 * (`combatBalance.rules.ts`) so that hero kills the stage's grunt at 00:00 in 2.5 s +- 20% on every
 * stage. Feature 014's single 1.0372 per stage is gone. Feature 041 (research R2): this is the
 * stage's start strength; regular enemies take a step factor on top (`REGULAR_STRENGTH_STEPS`), and
 * the 2.5 s target is replaced by the one-hit opening (spec FR-003).
 */
export const BAND_HP_GROWTH: Readonly<Record<BalanceTier, number>> = {
  common: 1.0835,
  uncommon: 1.011,
  rare: 1.008,
  epic: 1.0049,
}

/** The HP factor on a band's entry stage, against the common band's stage 1; HP never falls at an entry. */
export const BAND_HP_STEP: Readonly<Record<BalanceTier, number>> = {
  common: 1,
  uncommon: 1.851,
  rare: 2.565,
  epic: 4.034,
}

/** Enemy damage grows 6% per stage (unchanged since feature 013). */
export const STAGE_DAMAGE_GROWTH = 1.06
/** Enemy speed grows 0.5% of stage 1's per stage... */
export const STAGE_SPEED_GROWTH = 0.005
/** ...up to x1.2 (reached at stage 41). */
export const STAGE_SPEED_CAP = 1.2

/** First stage on which each regular type appears (FR-011). */
export const ENEMY_START_STAGE: Readonly<Record<RegularArchetype, number>> = {
  grunt: 1,
  runner: 1,
  brute: 1,
  swarmer: 3,
  shaman: 6,
  bomber: 9,
  shieldbearer: 13,
  splitter: 16,
}

/** How an enemy moves and acts; `Enemy` switches on it (research R1). */
export type EnemyBehaviour = "chase" | "ranged" | "bomber" | "shield" | "splitter"

export interface EnemyLook {
  /** Sprite tint, or null for the plain sprite. */
  tint: number | null
  /** Sprite, crowd radius and physics body scale. */
  scale: number
}

export interface EnemyTraits {
  behaviour: EnemyBehaviour
  /** Whether touch and swing damage apply (false for the shaman and the bomber, FR-006). */
  melee: boolean
  look: EnemyLook
}

const SPLITTER_TINT = 0x20b2aa
/** The mini-boss tint: the one source of the value (the stage director and the scene import it). */
export const ELITE_TINT = 0xff8030

// Looks are placeholders on the orc sprite (research R14); final art is the visual polish milestone.
export const ENEMY_TRAITS: Readonly<Record<EnemyArchetype, EnemyTraits>> = {
  grunt: { behaviour: "chase", melee: true, look: { tint: null, scale: 1 } },
  runner: { behaviour: "chase", melee: true, look: { tint: null, scale: 1 } },
  brute: { behaviour: "chase", melee: true, look: { tint: null, scale: 1 } },
  swarmer: { behaviour: "chase", melee: true, look: { tint: 0xb5e61d, scale: 0.6 } },
  shaman: { behaviour: "ranged", melee: false, look: { tint: 0x9b59ff, scale: 1 } },
  bomber: { behaviour: "bomber", melee: false, look: { tint: 0xff5a1f, scale: 0.9 } },
  shieldbearer: { behaviour: "shield", melee: true, look: { tint: 0x4682b4, scale: 1.2 } },
  splitter: { behaviour: "splitter", melee: true, look: { tint: SPLITTER_TINT, scale: 1.3 } },
  splitterCopy: { behaviour: "chase", melee: true, look: { tint: SPLITTER_TINT, scale: 0.7 } },
  // The elite is scaled x1.5 once by the stage director / scene (and the isElite radius factor),
  // so its look scale stays 1 here (feature 016 T007, plan review round 2).
  elite: { behaviour: "chase", melee: true, look: { tint: ELITE_TINT, scale: 1 } },
  boss: { behaviour: "chase", melee: true, look: { tint: null, scale: 1 } },
}

export const stageCountMultiplier = (stageNumber: number): number =>
  Math.min(STAGE_COUNT_CAP, 1 + STAGE_COUNT_GROWTH * (stageNumber - 1))

/** HP multiplier of the stage, unrounded: BAND_HP_STEP x BAND_HP_GROWTH^(stages into the balance tier). */
export const stageHpScale = (stageNumber: number): number => {
  const tier = balanceTier(stageNumber)
  return (
    BAND_HP_STEP[tier] *
    Math.pow(BAND_HP_GROWTH[tier], stageNumber - BALANCE_TIER_ENTRY_STAGE[tier])
  )
}

/** Damage multiplier of the stage, unrounded. */
export const stageDamageScale = (stageNumber: number): number =>
  Math.pow(STAGE_DAMAGE_GROWTH, stageNumber - 1)

export const stageSpeedMultiplier = (stageNumber: number): number =>
  Math.min(STAGE_SPEED_CAP, 1 + STAGE_SPEED_GROWTH * (stageNumber - 1))

export interface EnemyArchetypeStats {
  hp: number
  damage: number
  moveSpeed: number
  xpValue: number
  goldValue: number
}

/**
 * Every archetype's HP is its old (feature 013) value times this. Feature 016 T022 refit it (was
 * 88 / 12, feature 014 FR-013) with the band rule above, so a stage-1 grunt takes 2.5 s for the
 * band-geared hero. The boss keeps its proportion; the elite follows the boss (`ELITE_BOSS_HP_SHARE`,
 * 50%). Rounded per archetype below. Re-fit by feature 031 (24.08 to 19.45) after the class set
 * bonus was removed: the band-geared hero is weaker without it, so the grunt window (2.0 to 3.0 s)
 * and the boss-1 window hold again. 19.38 to 19.45 tie on the grunt midpoint (all give grunt HP
 * 233); 19.45 is the highest tied value, which keeps boss 1 closest to today. Feature 041
 * (research R2): regular enemies spawn with this HP times their strength step (0.08 in the
 * opening), so the 2.5 s grunt above is the stage's start strength, not the spawned grunt.
 */
export const ENEMY_HP_MULTIPLIER = 19.45

/**
 * The boss's HP on top of the shared rule (feature 016 T022, research R2): without it boss 1 would
 * take about 6 minutes, far past the pacing model's 45-s fight (`BOSS_FIGHT_MODEL_SECONDS`).
 */
export const BOSS_HP_FACTOR = 0.0945

/**
 * A mini-boss has this share of the HP the boss would have at the same stage and stage time, on
 * every difficulty (feature 016 T034, user decision 2026-10-30). It replaces the x10 grunt rule.
 */
export const ELITE_BOSS_HP_SHARE = 0.5

const withBaseHp = (oldHp: number): number => Math.round(oldHp * ENEMY_HP_MULTIPLIER)

export const ENEMY_ARCHETYPE_STATS: Record<EnemyArchetype, EnemyArchetypeStats> = {
  grunt: { hp: withBaseHp(12), damage: 6, moveSpeed: 70, xpValue: 1, goldValue: 1 },
  runner: { hp: withBaseHp(8), damage: 4, moveSpeed: 130, xpValue: 1, goldValue: 1 },
  brute: { hp: withBaseHp(40), damage: 14, moveSpeed: 55, xpValue: 3, goldValue: 4 },
  swarmer: { hp: withBaseHp(3), damage: 3, moveSpeed: 160, xpValue: 1, goldValue: 0 },
  shaman: { hp: withBaseHp(20), damage: 10, moveSpeed: 65, xpValue: 3, goldValue: 4 },
  bomber: { hp: withBaseHp(16), damage: 30, moveSpeed: 110, xpValue: 3, goldValue: 4 },
  shieldbearer: { hp: withBaseHp(50), damage: 12, moveSpeed: 50, xpValue: 5, goldValue: 6 },
  splitter: { hp: withBaseHp(40), damage: 10, moveSpeed: 60, xpValue: 5, goldValue: 6 },
  // HP is 30% of the splitter's (FR-008); XP and gold are splitShare(5, 3, 0) and (6, 3, 0). Only
  // DEV spawns read the XP and gold: real copies take their share of the parent.
  splitterCopy: {
    hp: Math.round(0.3 * withBaseHp(40)),
    damage: 5,
    moveSpeed: 100,
    xpValue: 1,
    goldValue: 2,
  },
  // The elite's table HP is not used: `scaleEnemyStats` takes its HP from the boss (ELITE_BOSS_HP_SHARE).
  elite: { hp: withBaseHp(120), damage: 22, moveSpeed: 75, xpValue: 5, goldValue: 20 },
  boss: { hp: withBaseHp(1200), damage: 35, moveSpeed: 60, xpValue: 25, goldValue: 200 },
}

/**
 * The boss's and the elite's HP and damage rise by this factor over the whole stage, on every
 * stage (FR-007). Feature 016 T023 raised it from 1.15 ** 9 (3.518) to 6.9 (about 1.24 ** 9), the
 * smallest 0.01-step value for which the reference card build never makes 06:00, 09:00 or 12:00
 * easier than 03:00 on any stage (FR-025, FR-026). Stage time 0 is unaffected (the rise is raised
 * to the stage fraction). Feature 041 (research R2): it drives bosses and elites only; regular
 * enemies rise in steps (`REGULAR_STRENGTH_STEPS`).
 */
export const TIME_HP_DAMAGE_RISE = 6.9
/** Speed rises by this factor over the whole stage. */
export const TIME_SPEED_RISE = 1.05 ** 9
/** Kill gold rises by this factor over the whole stage (FR-009). */
export const TIME_GOLD_RISE = 1.08 ** 9
/** A hard boss has this many times a normal boss's HP (FR-016). */
export const HARD_BOSS_HP_MULTIPLIER = 2.0
/** A hard boss hits this many times as hard as a normal boss. */
export const HARD_BOSS_DAMAGE_MULTIPLIER = 1.5

/** Share of the stage that has passed at stage time `stageTimeMs`, from 0 to 1. */
export const stageFraction = (stageNumber: number, stageTimeMs: number): number =>
  Math.min(1, Math.max(0, stageTimeMs / stageLengthMs(stageNumber)))

/** Kill gold multiplier at stage time `stageTimeMs`: 1 at the start, about 2 at the end. */
export const goldTimeScale = (stageNumber: number, stageTimeMs: number): number =>
  Math.pow(TIME_GOLD_RISE, stageFraction(stageNumber, stageTimeMs))

/**
 * Feature 041 (research R2, data-model "Strength step"): one row of the regular enemies' strength
 * table. From `fromFraction` of the stage length on, a regular enemy spawns with `hp` and `damage`
 * times the stage's start strength.
 */
export interface StrengthStep {
  /** Share of the stage length at which the step starts (inclusive), 0 to 1. */
  fromFraction: number
  /** Factor on the stage's start HP (`base.hp x stageHpScale`). */
  hp: number
  /** Factor on the stage's start damage (`base.damage x stageDamageScale`). */
  damage: number
}

/**
 * Feature 041 (research R2; FR-001 to FR-010): regular-enemy HP and damage change only at these
 * stage times (2:00, 5:00, 7:30, 10:00 and 12:30 of a 15-minute stage) and stay constant between
 * them. The opening's 0.08 HP makes every opening enemy die to one basic attack of the hero geared
 * for the stage; damage keeps today's start value there (FR-004). The last row ends within 10% of
 * today's 15:00 strength (FR-007). "Regular" here means every archetype except `boss` and `elite`,
 * so it includes `splitterCopy`, unlike the `RegularArchetype` type; the boss and the elite keep
 * the smooth `TIME_HP_DAMAGE_RISE`. Sorted by `fromFraction`, the first row at 0.
 */
export const REGULAR_STRENGTH_STEPS: readonly StrengthStep[] = Object.freeze([
  Object.freeze({ fromFraction: 0, hp: 0.08, damage: 1 }),
  Object.freeze({ fromFraction: 2 / 15, hp: 0.6, damage: 1.3 }),
  Object.freeze({ fromFraction: 1 / 3, hp: 1.5, damage: 1.9 }),
  Object.freeze({ fromFraction: 1 / 2, hp: 2.6, damage: 2.7 }),
  Object.freeze({ fromFraction: 2 / 3, hp: 3.8, damage: 3.9 }),
  Object.freeze({ fromFraction: 5 / 6, hp: 6.5, damage: 6.5 }),
])

/**
 * The strength step of stage time `stageTimeMs`: the last row whose start time,
 * `Math.round(fromFraction x stageLengthMs)`, is at or before it, compared in whole ms (119,999 ms
 * is the first row, 120,000 ms the second). Below 0 it is the first row; at and past the stage
 * length the last. Returns the shared frozen row, so per-spawn callers allocate nothing.
 */
export const regularStrengthAt = (stageNumber: number, stageTimeMs: number): StrengthStep => {
  const lengthMs = stageLengthMs(stageNumber)
  let current = REGULAR_STRENGTH_STEPS[0]
  for (let index = 1; index < REGULAR_STRENGTH_STEPS.length; index++) {
    const step = REGULAR_STRENGTH_STEPS[index]
    if (Math.round(step.fromFraction * lengthMs) <= stageTimeMs) current = step
  }
  return current
}

/**
 * The strength of an enemy that spawns at stage time `stageTimeMs`. HP uses the band rule
 * (`stageHpScale`) and damage 1.06^(stage-1) (feature 014, FR-013) as the stage's start strength:
 * - regular enemies (feature 041, research R2): Stat_New = Stat_Base x step factor x stage scale,
 *   the step of `regularStrengthAt`; HP is at least 1;
 * - the boss and the elite: Stat_New = Stat_Base x TIME_HP_DAMAGE_RISE^f x stage scale, where f is
 *   the share of the stage that has passed (0..1), with `BOSS_HP_FACTOR` and `ELITE_BOSS_HP_SHARE`.
 * Speed rises smoothly for every type and is softer: 1.05^9 over the stage x min(1.2, 1 + 0.005
 * (stage-1)), so enemies do not become impossible to kite (feature 013, research R2). XP and gold
 * are the type's base values.
 */
export const scaleEnemyStats = (
  archetype: EnemyArchetype,
  stageTimeMs: number,
  stageNumber: number
): EnemyArchetypeStats => {
  const base = ENEMY_ARCHETYPE_STATS[archetype]
  const fraction = stageFraction(stageNumber, stageTimeMs)
  const speedScale = Math.pow(TIME_SPEED_RISE, fraction) * stageSpeedMultiplier(stageNumber)
  const moveSpeed = Math.round(base.moveSpeed * speedScale)
  if (archetype === "boss" || archetype === "elite") {
    const timeAndStageHp = Math.pow(TIME_HP_DAMAGE_RISE, fraction) * stageHpScale(stageNumber)
    const damageScale = Math.pow(TIME_HP_DAMAGE_RISE, fraction) * stageDamageScale(stageNumber)
    // The boss HP is rounded once, here; the elite takes its share of that same value (T034).
    const bossHp = Math.round(ENEMY_ARCHETYPE_STATS.boss.hp * timeAndStageHp * BOSS_HP_FACTOR)
    return {
      hp: archetype === "boss" ? bossHp : Math.round(ELITE_BOSS_HP_SHARE * bossHp),
      damage: Math.round(base.damage * damageScale),
      moveSpeed,
      xpValue: base.xpValue,
      goldValue: base.goldValue,
    }
  }
  const step = regularStrengthAt(stageNumber, stageTimeMs)
  return {
    hp: Math.max(1, Math.round(base.hp * step.hp * stageHpScale(stageNumber))),
    damage: Math.round(base.damage * step.damage * stageDamageScale(stageNumber)),
    moveSpeed,
    xpValue: base.xpValue,
    goldValue: base.goldValue,
  }
}

/** A saved spawn stat a resume can use: a finite number above 0 (JSON stores NaN as null). */
const isSavedSpawnStat = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0

/**
 * The stats a saved enemy comes back with on a resume (feature 038, FR-010; research R8). It keeps
 * the strength it spawned with: the saved `maxHp` (as `hp`), `damage` and `moveSpeed` when all
 * three are finite and above 0. An entry without them (a save made before 038) or with a broken one
 * (the record check does not look at them) re-scales all three to the save time, never a mix. XP
 * and gold are the type's base values (kill gold scales at the kill), except a splitter copy's saved
 * share of its parent's. Bosses do not come here: their strength depends only on their index.
 */
export const restoredEnemyStats = (
  saved: EnemySnapshot,
  stageTimeMs: number,
  stageNumber: number
): EnemyArchetypeStats => {
  const scaled = scaleEnemyStats(saved.archetypeId, stageTimeMs, stageNumber)
  const isCopy = saved.archetypeId === "splitterCopy"
  const xpValue = isCopy ? (saved.xpValue ?? scaled.xpValue) : scaled.xpValue
  const goldValue = isCopy ? (saved.goldValue ?? scaled.goldValue) : scaled.goldValue
  const { maxHp, damage, moveSpeed } = saved
  if (isSavedSpawnStat(maxHp) && isSavedSpawnStat(damage) && isSavedSpawnStat(moveSpeed)) {
    return { hp: maxHp, damage, moveSpeed, xpValue, goldValue }
  }
  return { hp: scaled.hp, damage: scaled.damage, moveSpeed: scaled.moveSpeed, xpValue, goldValue }
}

/**
 * Stats of boss `bossIndex` (1..3): a boss scales with the stage time of its own boss minute
 * (FR-015). On hard HP is doubled and damage is x1.5 (FR-016).
 */
export const bossStats = (
  bossIndex: 1 | 2 | 3,
  stageNumber: number,
  difficulty: Difficulty
): EnemyArchetypeStats => {
  const normal = scaleEnemyStats("boss", bossTimesMs(stageNumber)[bossIndex - 1], stageNumber)
  if (difficulty !== "hard") return normal
  return {
    ...normal,
    hp: Math.round(normal.hp * HARD_BOSS_HP_MULTIPLIER),
    damage: Math.round(normal.damage * HARD_BOSS_DAMAGE_MULTIPLIER),
  }
}
