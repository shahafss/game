import { describe, expect, it } from "vitest"
// Moved from useGameplaySync.ts (feature 007 T009). The expectations were written against the old
// code and kept unchanged.
import { heroXpForRun } from "@/data/rewards.rules"
import { heroXpForRun as heroXpForRunInHeroes } from "@/data/heroes.config"

// feature 014: points come only from hero levels (FR-011), so computePassivePointsReward is gone.
// Feature 015 T012 ("feature 015: waves replaced by stage time", FR-043): the per-wave cases are
// rewritten on stage time; the XP is per stage minute and the stage does not matter.
describe("heroXpForRun", () => {
  it("is 0 for no stage time and proportional to the stage time, doubled for a victory", () => {
    const perMinute = heroXpForRun(60_000, false)
    expect(heroXpForRun(0, false)).toBe(0)
    expect(heroXpForRun(240_000, false)).toBeGreaterThanOrEqual(4 * perMinute - 2)
    expect(heroXpForRun(240_000, false)).toBeLessThanOrEqual(4 * perMinute + 2)
    expect(heroXpForRun(900_000, true)).toBe(2 * heroXpForRun(900_000, false))
  })
})

describe("rewards.rules re-export", () => {
  it("exposes the same heroXpForRun as heroes.config", () => {
    expect(heroXpForRun).toBe(heroXpForRunInHeroes)
  })
})
