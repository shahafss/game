import { describe, expect, it } from "vitest"
// Moved from useGameplaySync.ts (feature 007 T009). The expectations were written against the old
// code and kept unchanged.
import { heroXpForRun } from "@/data/rewards.rules"
import { heroXpForRun as heroXpForRunInHeroes } from "@/data/heroes.config"

// feature 014: points come only from hero levels (FR-011), so computePassivePointsReward is gone.
describe("heroXpForRun", () => {
  // feature 014: XP per wave by wave length, win doubles
  it("is 50 XP per stage-1 wave, doubled for a victory", () => {
    expect(heroXpForRun(1, 0, false)).toBe(0)
    expect(heroXpForRun(1, 4, false)).toBe(200)
    expect(heroXpForRun(1, 10, true)).toBe(1000)
  })
})

describe("rewards.rules re-export", () => {
  it("exposes the same heroXpForRun as heroes.config", () => {
    expect(heroXpForRun).toBe(heroXpForRunInHeroes)
  })
})
