import { describe, it, expect } from "vitest"
import { SKILL_CATALOG, getSkillDefinition } from "@/data/skills.catalog"
import type { SkillEffect } from "@/types/skills"

// Expected values per FR-016 / FR-017 (specs/001-rebaseline-bugfixes, data-model.md).

interface StatCardExpectation {
  cardKey: string
  effect: SkillEffect
  maxLevel: number
  levelDescriptions: string[]
}

const STAT_CARDS: StatCardExpectation[] = [
  {
    cardKey: "sharper_strikes",
    effect: { kind: "stat-bonus", bonuses: { atk: 3 } },
    maxLevel: 3,
    levelDescriptions: ["+3 attack.", "+3 attack (+6 total).", "+3 attack (+9 total)."],
  },
  {
    cardKey: "swift_feet",
    effect: { kind: "stat-bonus", bonuses: { moveSpeed: 45 } },
    maxLevel: 3,
    levelDescriptions: [
      "+45 move speed.",
      "+45 move speed (+90 total).",
      "+45 move speed (+135 total).",
    ],
  },
  {
    cardKey: "iron_skin",
    effect: { kind: "stat-bonus", bonuses: { hp: 25, def: 2 } },
    maxLevel: 3,
    levelDescriptions: [
      "+25 max HP, +2 defense.",
      "+25 max HP, +2 defense (+50 max HP, +4 defense total).",
      "+25 max HP, +2 defense (+75 max HP, +6 defense total).",
    ],
  },
  {
    cardKey: "rapid_fire",
    effect: { kind: "stat-multiplier", multipliers: { attackSpeed: 0.25 } },
    maxLevel: 1,
    levelDescriptions: ["+25% attack speed."],
  },
  {
    cardKey: "critical_eye",
    effect: { kind: "stat-bonus", bonuses: { critChance: 0.05 } },
    maxLevel: 3,
    levelDescriptions: [
      "+5% crit chance.",
      "+5% crit chance (+10% total).",
      "+5% crit chance (+15% total).",
    ],
  },
  {
    cardKey: "deadly_strikes",
    effect: { kind: "stat-bonus", bonuses: { critDmg: 0.4 } },
    maxLevel: 3,
    levelDescriptions: [
      "+0.4× crit damage.",
      "+0.4× crit damage (+0.8× total).",
      "+0.4× crit damage (+1.2× total).",
    ],
  },
  {
    cardKey: "prismatic_surge",
    effect: { kind: "stat-bonus", bonuses: { atk: 5, hp: 50 } },
    maxLevel: 1,
    levelDescriptions: ["+5 attack, +50 max HP."],
  },
]

describe("SKILL_CATALOG — stat-boost cards (FR-016, FR-017)", () => {
  it.each(STAT_CARDS)("$cardKey has the FR-016 effect and max level", (expected) => {
    const card = getSkillDefinition(expected.cardKey)

    expect(card).toBeDefined()
    expect(card?.effect).toEqual(expected.effect)
    expect(card?.maxLevel).toBe(expected.maxLevel)
  })

  it.each(STAT_CARDS)("$cardKey has the exact per-level descriptions", (expected) => {
    const card = getSkillDefinition(expected.cardKey)

    expect(card?.levelDescriptions).toEqual(expected.levelDescriptions)
    expect(card?.description).toBe(card?.levelDescriptions[0])
  })
})

describe("SKILL_CATALOG — weapon cards are unchanged", () => {
  it.each(["twin_fang", "arcane_orb", "shuriken"])("%s is a 4-level new-weapon card", (cardKey) => {
    const card = SKILL_CATALOG.find((entry) => entry.cardKey === cardKey)

    expect(card?.effect.kind).toBe("new-weapon")
    expect(card?.maxLevel).toBe(4)
  })
})
