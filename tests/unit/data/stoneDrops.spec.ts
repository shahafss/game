import { describe, expect, it } from "vitest"
import {
  BOSS_CHEST_SLOT_WEIGHT,
  MINI_CHEST_SLOT_WEIGHT,
  PURITY_CHANCE_DIVISOR,
  MATERIAL_BUDGET_PER_MINUTE_STAGE_1,
} from "@/data/materialDrops.config"
import {
  chestSlotMaterialChances,
  materialBudget,
  materialDropChance,
  materialDropScales,
} from "@/data/materialDrops.rules"
import { bossTimesMs } from "@/data/stages.config"
import type { KillMaterialArchetype } from "@/data/enemies.config"
import type { Difficulty } from "@/types/stages"

// Feature 012 T016: stones on the stage budget (research R7). This file guarded 011's own stone
// curve (STONE_BASE_CHANCE and its growth factors); it is rewritten for the new rules instead of
// deleted (Principle III). The chances now come from `materialDropChance(scales, "stone" |
// "purity", ...)`; the new model itself is tested in materialDrops.spec.ts.
// Feature 015 T010 ("feature 015: waves replaced by stage time"): the chances are read at stage
// time `t` instead of the wave, and a boss chest is read at the boss's time.

// feature 016: the caster is replaced by the Shaman
// feature 026: elites and bosses are no kill archetypes any more (their chests roll per slot)
const ARCHETYPES: KillMaterialArchetype[] = ["grunt", "runner", "brute", "shaman", "splitterCopy"]
const TIMES = [0, 60_000, 300_000, 600_000, 900_000]

const scalesOf = (stageNumber: number, difficulty: Difficulty = "normal", factor = 1) =>
  materialDropScales(stageNumber, difficulty, factor)

describe("stone chances on the stage budget", () => {
  it("gives a grunt at the start of stage 1 a chance above zero", () => {
    const scales = scalesOf(1)

    expect(materialDropChance(scales, "stone", "grunt", 0, 1)).toBeGreaterThan(0)
    expect(materialDropChance(scales, "purity", "grunt", 0, 1)).toBeGreaterThan(0)
  })

  it("makes a Purity Stone 1/5 of a stone for every archetype and stage time", () => {
    expect(PURITY_CHANCE_DIVISOR).toBe(5)
    for (const stageNumber of [1, 3, 5]) {
      const scales = scalesOf(stageNumber)
      for (const archetype of ARCHETYPES) {
        for (const t of TIMES) {
          // the per-minute constants are rounded (4 digits), so the ratio holds to 5e-4
          const stone = materialDropChance(scales, "stone", archetype, t, stageNumber)
          const purity = materialDropChance(scales, "purity", archetype, t, stageNumber)
          expect(Math.abs(purity / (stone / PURITY_CHANCE_DIVISOR) - 1)).toBeLessThan(5e-4)
        }
      }
    }
  })

  // feature 015: budget per stage minute, FR-044
  it("budgets half of 015's stones (0.01971 per stage-1 minute) and keeps the ratio: the Purity budget is the stone budget divided by 5", () => {
    const { stone, purity } = MATERIAL_BUDGET_PER_MINUTE_STAGE_1
    expect(Math.abs(purity / (stone / PURITY_CHANCE_DIVISOR) - 1)).toBeLessThan(5e-4)
    for (const stageNumber of [1, 5]) {
      const purity = materialBudget("purity", stageNumber, "normal")
      const stone = materialBudget("stone", stageNumber, "normal")
      expect(Math.abs(purity / (stone / PURITY_CHANCE_DIVISOR) - 1)).toBeLessThan(5e-4)
    }
  })

  // feature 026: "stones halved" (research R5): 015's budget was 0.01971 per stage-1 minute
  it("budgets half of 015's stones and a fifth of that in purity", () => {
    expect(MATERIAL_BUDGET_PER_MINUTE_STAGE_1.stone).toBeCloseTo(0.01971 / 2, 12)
    expect(MATERIAL_BUDGET_PER_MINUTE_STAGE_1.purity).toBeCloseTo(0.009855 / 5, 12)
  })

  it("budgets more stones per run on stage 5 than on stage 1, and scales a chance with the run's factor", () => {
    // A single kill's chance also depends on the stage's kill count (bigger stages spread the
    // budget over more kills), so the rise is a property of the per-run budget.
    expect(materialBudget("stone", 5, "normal")).toBeGreaterThan(
      materialBudget("stone", 1, "normal")
    )

    const stage5 = materialDropChance(scalesOf(5), "stone", "brute", 300_000, 5)
    const stage5Tenth = materialDropChance(scalesOf(5, "normal", 0.1), "stone", "brute", 300_000, 5)
    expect(stage5Tenth).toBeCloseTo(stage5 * 0.1, 12)
  })

  // feature 026: stones halved, chests per slot (research R5). The archetype table has no elite or
  // boss entry; a mini chest slot weighs 1200 grunts and a boss chest slot 1500.
  it("weights archetypes 1 / 1 / 3 / 3 and a chest slot weighs 1200 (mini) or 1500 (boss) grunts", () => {
    const scales = scalesOf(1)
    const t = bossTimesMs(1)[0]
    const grunt = materialDropChance(scales, "stone", "grunt", t, 1)

    expect(materialDropChance(scales, "stone", "runner", t, 1)).toBeCloseTo(grunt, 12)
    expect(materialDropChance(scales, "stone", "brute", t, 1)).toBeCloseTo(grunt * 3, 12)
    expect(materialDropChance(scales, "stone", "shaman", t, 1)).toBeCloseTo(grunt * 3, 12)
    // feature 016: the weights of the new types (research R1)
    expect(materialDropChance(scales, "stone", "swarmer", t, 1)).toBeCloseTo(grunt * 0.25, 12)
    for (const archetype of ["bomber", "shieldbearer", "splitter"] as const) {
      expect(materialDropChance(scales, "stone", archetype, t, 1), archetype).toBeCloseTo(
        grunt * 3,
        12
      )
    }
    expect(materialDropChance(scales, "stone", "splitterCopy", t, 1)).toBeCloseTo(grunt, 12)
    // the slot chance reads the normal chest scale (= the kill scale on normal at full factor)
    expect(chestSlotMaterialChances("boss", 1, t).stone).toBeCloseTo(
      grunt * BOSS_CHEST_SLOT_WEIGHT,
      12
    )
    expect(chestSlotMaterialChances("mini", 1, t).stone).toBeCloseTo(
      grunt * MINI_CHEST_SLOT_WEIGHT,
      12
    )
  })
})
