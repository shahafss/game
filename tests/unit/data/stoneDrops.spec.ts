import { describe, expect, it } from "vitest"
import { PURITY_CHANCE_DIVISOR, MATERIAL_BUDGET_PER_WAVE_STAGE_1 } from "@/data/materialDrops.config"
import {
  chestMaterialChance,
  materialBudget,
  materialDropChance,
  materialDropScales,
  stageWaveTable,
} from "@/data/materialDrops.rules"
import { STAGES } from "@/data/stages.config"
import type { EnemyArchetype } from "@/data/waves.config"
import type { Difficulty } from "@/types/stages"

// Feature 012 T016: stones on the stage budget (research R7). This file guarded 011's own stone
// curve (STONE_BASE_CHANCE and its growth factors); it is rewritten for the new rules instead of
// deleted (Principle III). The chances now come from `materialDropChance(scales, "stone" |
// "purity", ...)`; the new model itself is tested in materialDrops.spec.ts.

const ARCHETYPES: EnemyArchetype[] = ["grunt", "runner", "brute", "caster", "elite", "boss"]
const WAVES = [1, 2, 7, 15, 30]

const scalesOf = (stageNumber: number, difficulty: Difficulty = "normal", factor = 1) =>
  materialDropScales(
    stageNumber,
    stageWaveTable(STAGES[stageNumber - 1].id, difficulty),
    difficulty,
    factor
  )

describe("stone chances on the stage budget", () => {
  it("gives a grunt in wave 1 of stage 1 a chance above zero", () => {
    const scales = scalesOf(1)

    expect(materialDropChance(scales, "stone", "grunt", 1)).toBeGreaterThan(0)
    expect(materialDropChance(scales, "purity", "grunt", 1)).toBeGreaterThan(0)
  })

  it("makes a Purity Stone 1/5 of a stone for every archetype and wave", () => {
    expect(PURITY_CHANCE_DIVISOR).toBe(5)
    for (const stageNumber of [1, 3, 5]) {
      const scales = scalesOf(stageNumber)
      for (const archetype of ARCHETYPES) {
        for (const wave of WAVES) {
          // feature 013: the per-wave constants are rounded (4 digits), so the ratio holds to 5e-4
          const stone = materialDropChance(scales, "stone", archetype, wave)
          const purity = materialDropChance(scales, "purity", archetype, wave)
          expect(Math.abs(purity / (stone / PURITY_CHANCE_DIVISOR) - 1)).toBeLessThan(5e-4)
        }
      }
    }
  })

  // feature 013: budget per wave played, FR-013 (the per-wave constants replace the per-run ones)
  it("keeps the budget ratio: the Purity budget is the stone budget divided by 5", () => {
    const { stone, purity } = MATERIAL_BUDGET_PER_WAVE_STAGE_1
    expect(Math.abs(purity / (stone / PURITY_CHANCE_DIVISOR) - 1)).toBeLessThan(5e-4)
    for (const stageNumber of [1, 5]) {
      const purity = materialBudget("purity", stageNumber, "normal")
      const stone = materialBudget("stone", stageNumber, "normal")
      expect(Math.abs(purity / (stone / PURITY_CHANCE_DIVISOR) - 1)).toBeLessThan(5e-4)
    }
  })

  it("budgets more stones per run on stage 5 than on stage 1, and scales a chance with the run's factor", () => {
    // A single kill's chance also depends on the stage's wave table (longer stages spread the
    // budget over more kills), so the rise is a property of the per-run budget.
    expect(materialBudget("stone", 5, "normal")).toBeGreaterThan(materialBudget("stone", 1, "normal"))

    const stage5 = materialDropChance(scalesOf(5), "stone", "brute", 10)
    const stage5Tenth = materialDropChance(scalesOf(5, "normal", 0.1), "stone", "brute", 10)
    expect(stage5Tenth).toBeCloseTo(stage5 * 0.1, 12)
  })

  it("weights archetypes 1 / 1 / 3 / 3 / 20 and a one-boss chest weighs 2000 grunts", () => {
    const scales = scalesOf(1)
    const grunt = materialDropChance(scales, "stone", "grunt", 1)

    expect(materialDropChance(scales, "stone", "runner", 1)).toBeCloseTo(grunt, 12)
    expect(materialDropChance(scales, "stone", "brute", 1)).toBeCloseTo(grunt * 3, 12)
    expect(materialDropChance(scales, "stone", "caster", 1)).toBeCloseTo(grunt * 3, 12)
    expect(materialDropChance(scales, "stone", "elite", 1)).toBeCloseTo(grunt * 20, 12)
    // feature 013: the chest draw is chestMaterialChance (shared by the wave's bosses, R6)
    expect(chestMaterialChance(scales, "stone", 1, 1)).toBeCloseTo(grunt * 2000, 12)
    expect(chestMaterialChance(scales, "stone", 1, 2)).toBeCloseTo(grunt * 1000, 12)
  })
})
