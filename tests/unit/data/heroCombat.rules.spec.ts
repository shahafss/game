import { describe, it, expect } from "vitest"
import { CRIT_CHANCE_CAP, DEFENSE_K } from "@/data/heroCombat.config"
import { critRollChance, damageTaken, damageTakenReduction } from "@/data/heroCombat.rules"

// Feature 036 (decisions #1 and #12): pure rules for damage taken and the crit cap.

describe("heroCombat config", () => {
  it("fixes the Defense constant and the crit cap", () => {
    expect(DEFENSE_K).toBe(100)
    expect(CRIT_CHANCE_CAP).toBe(0.5)
  })
})

describe("damageTaken", () => {
  it.each([
    [37, 27, 29],
    [37, 0, 37],
    [2204, 43, 1541],
    [6, 17, 5],
    [6, 43, 4],
    [1, 192, 1],
    [0, 50, 0],
    [37, -5, 37],
  ])("damageTaken(%d, %d) is %d", (raw, defense, expected) => {
    expect(damageTaken(raw, defense)).toBe(expected)
  })

  it("returns the raw damage when Defense is 0 (raw 1..5000, sampled)", () => {
    for (let raw = 1; raw <= 5000; raw += 7) expect(damageTaken(raw, 0)).toBe(raw)
    expect(damageTaken(5000, 0)).toBe(5000)
  })

  it("never drops a positive hit below 1", () => {
    expect(damageTaken(1, 100000)).toBe(1)
    expect(damageTaken(3, 1000)).toBe(1)
  })

  it("returns 0 for a zero or negative raw hit", () => {
    expect(damageTaken(0, 0)).toBe(0)
    expect(damageTaken(-4, 20)).toBe(0)
  })
})

describe("damageTakenReduction", () => {
  it("is the share of damage Defense removes", () => {
    expect(damageTakenReduction(27)).toBeCloseTo(0.2126, 4)
    expect(damageTakenReduction(100)).toBeCloseTo(0.5, 10)
    expect(damageTakenReduction(147.5)).toBeCloseTo(0.596, 3)
  })

  it("is 0 for Defense 0 or below", () => {
    expect(damageTakenReduction(0)).toBe(0)
    expect(damageTakenReduction(-10)).toBe(0)
  })
})

describe("critRollChance", () => {
  it.each([
    [0, 0],
    [0.15, 0.15],
    [0.4, 0.4],
    [0.5, 0.5],
    [0.51, 0.5],
    [0.67, 0.5],
    [1, 0.5],
    [1.04, 0.5],
    [1.5, 0.5],
    [-0.2, 0],
  ])("critRollChance(%d) is %d", (chance, expected) => {
    expect(critRollChance(chance)).toBe(expected)
  })
})
