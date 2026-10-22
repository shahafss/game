import { describe, expect, it } from "vitest"
// Moved from useGameplaySync.ts (feature 007 T009). The expectations were written against the old
// code and kept unchanged.
import { computePassivePointsReward, heroXpForRun } from "@/data/rewards.rules"
import { heroXpForRun as heroXpForRunInHeroes } from "@/data/heroes.config"

// Balance lock (SC-006): the run-end reward numbers.
describe("computePassivePointsReward", () => {
  it.each<[number, number]>([
    [0, 0],
    [1, 1],
    [4, 1],
    [5, 2],
    [9, 2],
    [10, 3],
    [19, 3],
    [20, 4],
    [30, 4],
  ])("normal, %i waves survived gives %i points", (survivedWaves, expected) => {
    expect(computePassivePointsReward(survivedWaves, "normal")).toBe(expected)
  })

  it.each<[number, number]>([
    [0, 1],
    [1, 2],
    [5, 3],
    [10, 4],
    [20, 5],
  ])("hard adds one point: %i waves survived gives %i points", (survivedWaves, expected) => {
    expect(computePassivePointsReward(survivedWaves, "hard")).toBe(expected)
  })
})

describe("heroXpForRun", () => {
  it("is 50 XP per wave, plus 500 for a victory", () => {
    expect(heroXpForRun(0, false)).toBe(0)
    expect(heroXpForRun(4, false)).toBe(200)
    expect(heroXpForRun(10, true)).toBe(1000)
  })
})

describe("rewards.rules re-export", () => {
  it("exposes the same heroXpForRun as heroes.config", () => {
    expect(heroXpForRun).toBe(heroXpForRunInHeroes)
  })
})
