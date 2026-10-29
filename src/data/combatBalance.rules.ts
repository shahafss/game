// Combat balance check (feature 014, research R9, FR-013 / FR-014). Pure: how many hits a hero
// needs for an enemy. Used by the balance test and for the play-test report; the game does not
// call it.
import type { Item } from "@/types/item"
import type { ItemId } from "@/types/ids"
import { toItemId } from "@/types/ids"
import { createItem } from "@/data/itemFactory"
import { listItemBasesBySlot, WEAPON_TYPE_HERO } from "@/data/items.catalog"
import { BASIC_ATTACK_CONFIG } from "@/data/basicAttack.config"
import { computeCharacterStats } from "@/data/characterStats.rules"
import { computeHeroLevelBonus, getHeroConfig } from "@/data/heroes.config"
import { scaleEnemyStats } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"

export const BALANCE_HEROES = ["warrior", "archer", "mage"] as const
export type BalanceHeroId = (typeof BALANCE_HEROES)[number]

export const BALANCE_ARCHETYPES: readonly EnemyArchetype[] = [
  "grunt",
  "runner",
  "brute",
  "caster",
  "elite",
  "boss",
]

/** A hero's power for the check: its level and passive ranks (gear is the class weapon only). */
export interface BalanceCase {
  label: string
  level: number
  skillTree: Readonly<Record<string, number>>
}

/** The level-1 hero without passives (the FR-013 target). */
export const BASE_CASE: BalanceCase = { label: "level 1, no passives", level: 1, skillTree: {} }

/** The mid-game hero of FR-014, reported only: level 25, Vitality 4 + Might trunk + Fury 5. */
export const MID_GAME_CASE: BalanceCase = {
  label: "mid-game: level 25, Vitality 4, Strength 5, Precision 5, Ferocity 5, Fury 5",
  level: 25,
  skillTree: { vitality: 4, strength: 5, precision: 5, ferocity: 5, fury: 5 },
}

/** What the hit depends on; missing parts mean level 1 and no passives. */
export type HeroPower = Partial<Pick<BalanceCase, "level" | "skillTree">>

export interface BalanceRow {
  hero: BalanceHeroId
  stageNumber: number
  archetype: EnemyArchetype
  hp: number
  hit: number
  hits: number
}

/** The common +0 weapon of the hero's class: sword, bow or staff from the catalog. */
const classWeapon = (heroId: BalanceHeroId): Item => {
  const base = listItemBasesBySlot("weapon").find(
    (candidate) => candidate.weaponType && WEAPON_TYPE_HERO[candidate.weaponType] === heroId
  )
  if (!base) throw new Error(`No class weapon for hero ${heroId}`)
  return createItem({ id: toItemId(`balance-${heroId}`), baseId: base.baseId, rarity: "common" })
}

/** Damage of one hit: round(atk x weapon multiplier), without a crit. */
export const heroHitDamage = (
  heroId: BalanceHeroId,
  balanceCase: HeroPower = BASE_CASE
): number => {
  const weapon = classWeapon(heroId)
  const weaponType = weapon.weaponType
  if (!weaponType) throw new Error(`Class weapon of ${heroId} has no weapon type`)
  const equipped: Partial<Record<"weapon", ItemId>> = { weapon: weapon.id }
  const stats = computeCharacterStats({
    heroId,
    inventory: [weapon],
    equipped,
    skillTree: { ...(balanceCase.skillTree ?? {}) },
    heroBaseStats: getHeroConfig(heroId)?.baseStats,
    heroLevelBonus: computeHeroLevelBonus(heroId, balanceCase.level ?? 1),
  })
  return Math.round(stats.atk * BASIC_ATTACK_CONFIG[weaponType].damageMultiplier)
}

/** Hits (no crits) the hero needs for one enemy of the archetype on the stage at stage time `stageTimeMs`. */
export const hitsToKill = (
  heroId: BalanceHeroId,
  stageNumber: number,
  stageTimeMs: number,
  archetype: EnemyArchetype,
  balanceCase: HeroPower = BASE_CASE
): number =>
  Math.max(
    1,
    Math.ceil(
      scaleEnemyStats(archetype, stageTimeMs, stageNumber).hp / heroHitDamage(heroId, balanceCase)
    )
  )

/** Mean of the three classes' hits: the FR-013 target applies to this (spec clarification). */
export const meanHitsToKill = (
  stageNumber: number,
  stageTimeMs: number,
  archetype: EnemyArchetype,
  balanceCase: HeroPower = BASE_CASE
): number => {
  const total = BALANCE_HEROES.reduce(
    (sum, heroId) => sum + hitsToKill(heroId, stageNumber, stageTimeMs, archetype, balanceCase),
    0
  )
  return total / BALANCE_HEROES.length
}

export const balanceRows = (
  stageNumbers: readonly number[],
  stageTimeMs: number,
  balanceCase: BalanceCase = BASE_CASE
): BalanceRow[] => {
  const rows: BalanceRow[] = []
  for (const stageNumber of stageNumbers) {
    for (const archetype of BALANCE_ARCHETYPES) {
      const hp = scaleEnemyStats(archetype, stageTimeMs, stageNumber).hp
      for (const hero of BALANCE_HEROES) {
        const hit = heroHitDamage(hero, balanceCase)
        rows.push({
          hero,
          stageNumber,
          archetype,
          hp,
          hit,
          hits: hitsToKill(hero, stageNumber, stageTimeMs, archetype, balanceCase),
        })
      }
    }
  }
  return rows
}

/** The mid-game case on one stage and stage time (FR-014): computed and reported, never asserted. */
export const midGameRows = (stageNumber: number, stageTimeMs: number): BalanceRow[] =>
  balanceRows([stageNumber], stageTimeMs, MID_GAME_CASE)

/** The table as text: one line per stage and archetype, hits as Warrior / Archer / Mage and mean. */
export const balanceReport = (
  stageNumbers: readonly number[],
  stageTimeMs: number,
  balanceCase: BalanceCase = BASE_CASE
): string => {
  const lines = [
    `Hits to kill, stage time ${stageTimeMs} ms, ${balanceCase.label} (hit W/A/M: ${BALANCE_HEROES.map((hero) => heroHitDamage(hero, balanceCase)).join("/")})`,
    "stage archetype  HP    hits W/A/M    mean",
  ]
  for (const stageNumber of stageNumbers) {
    for (const archetype of BALANCE_ARCHETYPES) {
      const hits = BALANCE_HEROES.map((hero) =>
        hitsToKill(hero, stageNumber, stageTimeMs, archetype, balanceCase)
      )
      const hp = scaleEnemyStats(archetype, stageTimeMs, stageNumber).hp
      const mean = (hits.reduce((sum, count) => sum + count, 0) / hits.length).toFixed(1)
      lines.push(
        `${String(stageNumber).padEnd(6)}${archetype.padEnd(10)}${String(hp).padEnd(6)}${hits.join("/").padEnd(14)}${mean}`
      )
    }
  }
  return lines.join("\n")
}
