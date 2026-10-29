import { describe, it, expect } from "vitest"
import {
  BALANCE_ARCHETYPES,
  BALANCE_HEROES,
  MID_GAME_CASE,
  balanceReport,
  balanceRows,
  heroHitDamage,
  hitsToKill,
  meanHitsToKill,
  midGameRows,
} from "@/data/combatBalance.rules"

// Feature 015 T008: waves replaced by stage time. The `wave` parameter is now `stageTimeMs`; the
// balance case uses 0 (the old wave 1), so the 3 / 6 mean-hit targets stay unchanged.
const START = 0

describe("heroHitDamage (level 1, common +0 class weapon, no passives, no crit)", () => {
  it("is 33 / 22 / 54 for Warrior / Archer / Mage", () => {
    expect(heroHitDamage("warrior")).toBe(33)
    expect(heroHitDamage("archer")).toBe(22)
    expect(heroHitDamage("mage")).toBe(54)
  })

  it("rises with hero level and passive ranks", () => {
    expect(heroHitDamage("warrior", { level: 25 })).toBeGreaterThanOrEqual(33)
    expect(heroHitDamage("mage", { level: 25 })).toBeGreaterThan(54)
    expect(heroHitDamage("warrior", { skillTree: { strength: 5 } })).toBe(Math.round(32 * 1.5))
  })
})

describe("hitsToKill (FR-013: 3 hits on stage 1, 6 on stage 20, mean of the three classes)", () => {
  it("stage 1, stage time 0, grunt: 3 / 4 / 2 with a mean of 3 +- 0.5", () => {
    expect(hitsToKill("warrior", 1, START, "grunt")).toBe(3)
    expect(hitsToKill("archer", 1, START, "grunt")).toBe(4)
    expect(hitsToKill("mage", 1, START, "grunt")).toBe(2)
    expect(Math.abs(meanHitsToKill(1, START, "grunt") - 3)).toBeLessThanOrEqual(0.5)
  })

  it("stage 20, stage time 0, grunt: 6 / 8 / 4 with a mean of 6 +- 0.5", () => {
    expect(hitsToKill("warrior", 20, START, "grunt")).toBe(6)
    expect(hitsToKill("archer", 20, START, "grunt")).toBe(8)
    expect(hitsToKill("mage", 20, START, "grunt")).toBe(4)
    expect(Math.abs(meanHitsToKill(20, START, "grunt") - 6)).toBeLessThanOrEqual(0.5)
  })

  it("never needs fewer than one hit", () => {
    for (const hero of BALANCE_HEROES) {
      for (const archetype of BALANCE_ARCHETYPES) {
        expect(hitsToKill(hero, 1, START, archetype)).toBeGreaterThanOrEqual(1)
      }
    }
  })
})

describe("balance table (reported for the play-test)", () => {
  it("has a row for every archetype, hero and stage 1 / 20", () => {
    const rows = balanceRows([1, 20], START)
    expect(rows).toHaveLength(BALANCE_ARCHETYPES.length * BALANCE_HEROES.length * 2)
    // The table goes to the test log so the play-test notes can quote it.
    console.log(balanceReport([1, 20], START))
  })

  it("computes the mid-game case (level 25, Might trunk + Fury) without asserting a target (FR-014)", () => {
    expect(MID_GAME_CASE.level).toBe(25)
    const rows = midGameRows(1, START)
    expect(rows).toHaveLength(BALANCE_ARCHETYPES.length * BALANCE_HEROES.length)
    for (const row of rows) expect(row.hits).toBeGreaterThanOrEqual(1)
    console.log(balanceReport([1, 20], START, MID_GAME_CASE))
  })
})
