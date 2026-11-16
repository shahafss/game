// Combat balance check (feature 016, research R3; FR-022 to FR-025). Pure: the time a hero needs
// to kill an enemy (feature 014 counted hits). Used by the balance test and for the play-test
// report; the game does not call it. The hero level of a stage comes from the test-only pacing
// model, so every function takes the level as input.
import type { Item, Rarity } from "@/types/item"
import type { CharacterStats } from "@/types/character"
import type { ItemId } from "@/types/ids"
import { toItemId } from "@/types/ids"
import { createItem } from "@/data/itemFactory"
import { HERO_GEAR_THEME, listItemBasesBySlot, WEAPON_TYPE_HERO } from "@/data/items.catalog"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { computeCharacterStats } from "@/data/characterStats.rules"
import { computeHeroLevelBonus, getHeroConfig, MAX_HERO_LEVEL } from "@/data/heroes.config"
import { REGULAR_ARCHETYPES, balanceTier, scaleEnemyStats } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import { applyRunPassives } from "@/data/runStats.rules"
import { critRollChance } from "@/data/heroCombat.rules"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import { bossTimesMs } from "@/data/stages.config"
import type { EquipSlot } from "@/types/item"

export const BALANCE_HEROES = ["warrior", "archer", "mage"] as const
export type BalanceHeroId = (typeof BALANCE_HEROES)[number]

/** The types the report lists: the regular stream, the mini-boss and the boss (no splitter copy). */
export const BALANCE_ARCHETYPES: readonly EnemyArchetype[] = [
  ...REGULAR_ARCHETYPES,
  "elite",
  "boss",
]

const MS_PER_SECOND = 1_000
const MS_PER_MINUTE = 60_000

/** The set slots in the order the report and the tests list them. */
const GEAR_SLOTS: readonly EquipSlot[] = [
  "weapon",
  "armor",
  "helmet",
  "gloves",
  "boots",
  "amulet",
  "ring",
]

/** What a reference hero wears: the class weapon only, or a full 7-slot set of one rarity and level. */
export type BalanceGear = "weapon-only" | { rarity: Rarity; level: number }

/** What a hero's damage depends on. */
export interface HeroPower {
  level: number
  /** Passive ranks by node id. Ranks of the other class's fork are ignored (forks are exclusive). */
  skillTree: Readonly<Record<string, number>>
  gear: BalanceGear
  /** In-run passive skills: card key to level (feature 028). */
  cards: Readonly<Record<string, number>>
}

/** The base hero (FR-023, reported only): level 1, a common +0 class weapon, no passives, no cards. */
export const BASE_POWER: HeroPower = { level: 1, skillTree: {}, gear: "weapon-only", cards: {} }

/**
 * The damage passives a class buys, in order, as [node id, ranks] (research R3). The trunk is
 * shared; the Warrior takes the Berserker fork, the Archer and the Mage the Assassin fork.
 */
export const DAMAGE_PASSIVE_ORDER: Readonly<
  Record<BalanceHeroId, readonly (readonly [nodeId: string, ranks: number])[]>
> = {
  warrior: [
    ["vitality", 4],
    ["strength", 5],
    ["precision", 5],
    ["ferocity", 5],
    ["fury", 10],
    ["frenzy", 10],
    ["rampage", 10],
  ],
  archer: [
    ["vitality", 4],
    ["strength", 5],
    ["precision", 5],
    ["ferocity", 5],
    ["deadeye", 10],
    ["lethality", 10],
    ["flurry", 10],
  ],
  mage: [
    ["vitality", 4],
    ["strength", 5],
    ["precision", 5],
    ["ferocity", 5],
    ["deadeye", 10],
    ["lethality", 10],
    ["flurry", 10],
  ],
}

/** Every node a damage order buys, and the nodes of each class (for the fork filter). */
const OWN_NODES: Readonly<Record<BalanceHeroId, ReadonlySet<string>>> = {
  warrior: new Set(DAMAGE_PASSIVE_ORDER.warrior.map(([nodeId]) => nodeId)),
  archer: new Set(DAMAGE_PASSIVE_ORDER.archer.map(([nodeId]) => nodeId)),
  mage: new Set(DAMAGE_PASSIVE_ORDER.mage.map(([nodeId]) => nodeId)),
}
const ORDERED_NODES: ReadonlySet<string> = new Set([
  ...OWN_NODES.warrior,
  ...OWN_NODES.archer,
  ...OWN_NODES.mage,
])

/** Passive ranks for `points` points spent along one class's order. */
const spendAlongOrder = (heroId: BalanceHeroId, points: number): Record<string, number> => {
  const ranks: Record<string, number> = {}
  let remaining = Math.max(0, points)
  for (const [nodeId, maxRanks] of DAMAGE_PASSIVE_ORDER[heroId]) {
    if (remaining <= 0) break
    const spent = Math.min(maxRanks, remaining)
    ranks[nodeId] = spent
    remaining -= spent
  }
  return ranks
}

/**
 * The band-geared hero of a stage (FR-024): a full set of the stage's balance tier
 * (`balanceTier`, not the drop bands of feature 026) at +0, the
 * given hero level, and level - 1 points spent along each class's damage order. The skill tree
 * holds the ranks of every class's fork; `heroCombatStats` counts only the hero's own.
 */
export const bandGearedPower = (stageNumber: number, level: number): HeroPower => {
  const safeLevel = Math.min(MAX_HERO_LEVEL, Math.max(1, Math.floor(level)))
  const skillTree: Record<string, number> = {}
  for (const heroId of BALANCE_HEROES) {
    for (const [nodeId, ranks] of Object.entries(spendAlongOrder(heroId, safeLevel - 1))) {
      skillTree[nodeId] = Math.max(skillTree[nodeId] ?? 0, ranks)
    }
  }
  return {
    level: safeLevel,
    skillTree,
    gear: { rarity: balanceTier(stageNumber), level: 0 },
    cards: {},
  }
}

/** The minutes of the card reference table (FR-025). */
export type CardMinute = 3 | 6 | 9 | 12

/**
 * Fraction a later minute's time to kill may fall below minute 3's (FR-025; feature 028: the
 * user's 5% tolerance for the passives, which are percentages).
 */
export const CARD_BUILD_TOLERANCE = 0.05

/**
 * The passives a hero typically holds at each minute (FR-025; feature 028, research R15). Hand-
 * written, in levels per passive. Active skills are not modelled.
 */
export const REFERENCE_CARD_BUILDS: Readonly<Record<CardMinute, Readonly<Record<string, number>>>> =
  {
    3: { might: 1, critical_eye: 1 },
    6: { might: 2, critical_eye: 1, deadly_strikes: 1, haste: 1 },
    9: { might: 3, critical_eye: 2, deadly_strikes: 2, haste: 2 },
    12: { might: 4, critical_eye: 3, deadly_strikes: 3, haste: 2 },
  }

export const CARD_MINUTES: readonly CardMinute[] = [3, 6, 9, 12]

/** The band-geared hero plus the reference stat cards of the minute. */
export const cardBuildPower = (
  stageNumber: number,
  level: number,
  minute: CardMinute
): HeroPower => ({
  ...bandGearedPower(stageNumber, level),
  cards: REFERENCE_CARD_BUILDS[minute],
})

/** The items of a gear spec for a hero: the class weapon, or the 7-slot set (first catalog base of each slot). */
export const buildGear = (heroId: BalanceHeroId, gear: BalanceGear): Item[] => {
  const rarity: Rarity = gear === "weapon-only" ? "common" : gear.rarity
  const level = gear === "weapon-only" ? 0 : gear.level
  const slots = gear === "weapon-only" ? GEAR_SLOTS.slice(0, 1) : GEAR_SLOTS
  const theme = HERO_GEAR_THEME[heroId]
  return slots.map((slot) => {
    const base = listItemBasesBySlot(slot).find((candidate) => {
      if (slot === "weapon") {
        return (
          candidate.weaponType !== undefined && WEAPON_TYPE_HERO[candidate.weaponType] === heroId
        )
      }
      return candidate.theme === undefined || candidate.theme === theme
    })
    if (!base) throw new Error(`No ${slot} base for hero ${heroId}`)
    return createItem({
      id: toItemId(`balance-${heroId}-${slot}`),
      baseId: base.baseId,
      rarity,
      level,
    })
  })
}

const treeOf = (heroId: BalanceHeroId, skillTree: Readonly<Record<string, number>>) => {
  const own: Record<string, number> = {}
  for (const [nodeId, ranks] of Object.entries(skillTree)) {
    if (ORDERED_NODES.has(nodeId) && !OWN_NODES[heroId].has(nodeId)) continue
    own[nodeId] = ranks
  }
  return own
}

/**
 * Permanent stats of the hero (hero, level, gear, passives), then the run passives as `Player` applies them.
 * Exported so the balance spec can compare it with and without cards.
 */
export const heroStats = (heroId: BalanceHeroId, power: HeroPower): CharacterStats => {
  // A typo in a card key would otherwise change nothing and pass silently.
  for (const cardKey of Object.keys(power.cards)) {
    if (getSkillDefinitionByKey(cardKey)?.kind !== "passive") {
      throw new Error(`combatBalance: "${cardKey}" is not a passive skill key`)
    }
  }
  const items = buildGear(heroId, power.gear)
  const equipped: Partial<Record<EquipSlot, ItemId>> = {}
  for (const item of items) equipped[item.slot] = item.id
  const stats: CharacterStats = {
    ...computeCharacterStats({
      inventory: items,
      equipped,
      skillTree: treeOf(heroId, power.skillTree),
      heroBaseStats: getHeroConfig(heroId)?.baseStats,
      heroLevelBonus: computeHeroLevelBonus(heroId, power.level),
    }),
  }
  // The passives apply to the permanent stats exactly as `Player.setRunPassives` does.
  return applyRunPassives(stats, power.cards)
}

export interface HeroCombatStats {
  /** Mean damage of one hit, crits included. */
  expectedHit: number
  /** Damage of one hit without a crit: round(atk x weapon multiplier). */
  nonCritHit: number
  attacksPerSecond: number
}

const classWeaponType = (heroId: BalanceHeroId): "sword" | "bow" | "staff" => {
  if (heroId === "warrior") return "sword"
  return heroId === "archer" ? "bow" : "staff"
}

/** Damage and attack rate of the hero's basic attack (single target; the hero's plain basic attack). */
export const heroCombatStats = (heroId: BalanceHeroId, power: HeroPower): HeroCombatStats => {
  const stats = heroStats(heroId, power)
  const attack = BASIC_ATTACK_CONFIG[classWeaponType(heroId)]
  const nonCritHit = Math.round(stats.atk * attack.damageMultiplier)
  // The chance every crit roll uses in the run: capped at 50% (feature 036, research R8)
  const critChance = critRollChance(stats.critChance)
  return {
    nonCritHit,
    expectedHit: nonCritHit * (1 + critChance * (stats.critDmg - 1)),
    attacksPerSecond: (stats.attackSpeed * MS_PER_SECOND) / attack.cooldownMs,
  }
}

/**
 * Mean damage of one special-skill hit (feature 027, SC-001): the hero's attack times the skill's
 * multiplier times the mean crit factor. The multiplier replaces the weapon's, it does not stack.
 */
export const expectedSkillHit = (
  heroId: BalanceHeroId,
  power: HeroPower,
  multiplier: number
): number => {
  const stats = heroStats(heroId, power)
  // Capped at 50% as in the run (feature 036); crit damage is used as it is
  const critChance = critRollChance(stats.critChance)
  return stats.atk * multiplier * (1 + critChance * (stats.critDmg - 1))
}

/** Seconds the hero needs to kill one enemy: hp / (expected hit x attacks per second). */
export const timeToKillSeconds = (
  heroId: BalanceHeroId,
  power: HeroPower,
  archetype: EnemyArchetype,
  stageNumber: number,
  stageTimeMs: number
): number => {
  const { expectedHit, attacksPerSecond } = heroCombatStats(heroId, power)
  return scaleEnemyStats(archetype, stageTimeMs, stageNumber).hp / (expectedHit * attacksPerSecond)
}

/** Hits (no crits) the hero needs for one enemy; reported for the swarmer (US4 AS5). */
export const hitsToKill = (
  heroId: BalanceHeroId,
  power: HeroPower,
  archetype: EnemyArchetype,
  stageNumber: number,
  stageTimeMs: number
): number =>
  Math.max(
    1,
    Math.ceil(
      scaleEnemyStats(archetype, stageTimeMs, stageNumber).hp /
        heroCombatStats(heroId, power).nonCritHit
    )
  )

/** Mean of the three classes' time to kill: the FR-024 and FR-025 targets apply to this. */
export const meanTimeToKill = (
  power: HeroPower,
  archetype: EnemyArchetype,
  stageNumber: number,
  stageTimeMs: number
): number =>
  BALANCE_HEROES.reduce(
    (sum, heroId) => sum + timeToKillSeconds(heroId, power, archetype, stageNumber, stageTimeMs),
    0
  ) / BALANCE_HEROES.length

const clock = (minutes: number): string => `${String(minutes).padStart(2, "0")}:00`

const secondsText = (seconds: number): string => seconds.toFixed(2)

/**
 * The play-test report (FR-023, US4 AS5, SC-004): per stage, every type's HP and mean time to
 * kill at 00:00 for the base hero and the band-geared hero, the band-geared card builds at 03:00
 * to 12:00, the boss at its first boss minute, and the swarmer's hits. `levelOfStage` gives the
 * band-geared hero level (the pacing model, test side).
 */
export const balanceReport = (
  stageNumbers: readonly number[],
  levelOfStage: (stageNumber: number) => number
): string => {
  const lines: string[] = [
    `FR-023 base hero, stage-1 grunt at 00:00: ${secondsText(meanTimeToKill(BASE_POWER, "grunt", 1, 0))} s (mean of Warrior / Archer / Mage, no target)`,
    "",
  ]
  for (const stageNumber of stageNumbers) {
    const level = levelOfStage(stageNumber)
    const geared = bandGearedPower(stageNumber, level)
    const gearLabel = geared.gear === "weapon-only" ? "weapon" : `${geared.gear.rarity} +0 set`
    lines.push(
      `Stage ${stageNumber}: band-geared hero = ${gearLabel}, level ${level}. Time to kill in seconds, mean of Warrior / Archer / Mage.`
    )
    lines.push(
      [
        "type".padEnd(14),
        "HP@00:00".padStart(10),
        "base".padStart(8),
        "geared".padStart(8),
        ...CARD_MINUTES.map((minute) => `cards ${clock(minute)}`.padStart(13)),
      ].join("")
    )
    for (const archetype of BALANCE_ARCHETYPES) {
      const hp = scaleEnemyStats(archetype, 0, stageNumber).hp
      lines.push(
        [
          (archetype === "boss" ? "boss@00:00" : archetype).padEnd(14),
          String(hp).padStart(10),
          secondsText(meanTimeToKill(BASE_POWER, archetype, stageNumber, 0)).padStart(8),
          secondsText(meanTimeToKill(geared, archetype, stageNumber, 0)).padStart(8),
          ...CARD_MINUTES.map((minute) =>
            secondsText(
              meanTimeToKill(
                cardBuildPower(stageNumber, level, minute),
                archetype,
                stageNumber,
                minute * MS_PER_MINUTE
              )
            ).padStart(13)
          ),
        ].join("")
      )
    }
    const bossTimeMs = bossTimesMs(stageNumber)[0]
    lines.push(
      "(the boss row above is the boss's stats at 00:00; the line below is the real fight)"
    )
    lines.push(
      `boss 1 at ${clock(bossTimeMs / MS_PER_MINUTE)}: HP ${scaleEnemyStats("boss", bossTimeMs, stageNumber).hp}, geared ${secondsText(meanTimeToKill(geared, "boss", stageNumber, bossTimeMs))} s`
    )
    const hitsText = (power: HeroPower): string =>
      BALANCE_HEROES.map((heroId) => hitsToKill(heroId, power, "swarmer", stageNumber, 0)).join("/")
    lines.push(
      `swarmer hits at 00:00 (W/A/M): base ${hitsText(BASE_POWER)}, geared ${hitsText(geared)}`
    )
    lines.push("")
  }
  return lines.join("\n")
}
