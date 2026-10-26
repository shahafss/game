import { describe, expect, it } from "vitest"
import { markStageCompleted } from "@/data/stages.rules"
import {
  STAGES,
  STAGE_COUNT,
  getStageById,
  stageNumberOf,
  waveCountForStage,
} from "@/data/stages.config"
import { toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"

const stageId = (number: number): StageId => toStageId(`stage_${number}`)
const [STAGE_1, STAGE_2] = [1, 2].map(stageId)
const STAGE_50 = stageId(50)

// Feature 013 T002 (FR-001, FR-002, FR-003): 50 generated stages. The old `evaluateUnlocks`
// cases are removed: feature 013 unlocks a stage only by clearing the one before it (FR-003).
describe("generated stages", () => {
  it("has 50 stages with ids stage_1..stage_50 in order", () => {
    expect(STAGE_COUNT).toBe(50)
    expect(STAGES).toHaveLength(50)
    STAGES.forEach((stage, index) => {
      expect(stage.id).toBe(`stage_${index + 1}`)
      expect(stage.stageNumber).toBe(index + 1)
    })
  })

  it.each<[number, string]>([
    [1, "Cursed Crypt"],
    [2, "Ashen Forest"],
    [5, "Abyssal Throne"],
    [6, "Cursed Crypt II"],
    [11, "Cursed Crypt III"],
    [21, "Cursed Crypt V"],
    [50, "Abyssal Throne X"],
  ])("names stage %i %s", (number, name) => {
    expect(getStageById(`stage_${number}`)?.name).toBe(name)
  })

  it("cycles the five backgrounds", () => {
    const cycle = ["bg_crypt", "bg_forest", "bg_citadel", "bg_volcano", "bg_abyss"]
    STAGES.forEach((stage, index) => expect(stage.background).toBe(cycle[index % 5]))
  })

  it("has a flavour-only description without unlock wording", () => {
    for (const stage of STAGES) {
      expect(stage.description.length).toBeGreaterThan(0)
      expect(stage.description.toLowerCase()).not.toMatch(/wave|unlock|complete/)
    }
  })

  it("has no unlock condition field", () => {
    expect("unlockCondition" in STAGES[0]).toBe(false)
  })

  it.each<[number, number]>([
    [1, 10],
    [10, 10],
    [11, 15],
    [20, 15],
    [21, 20],
    [30, 20],
    [31, 25],
    [40, 25],
    [41, 30],
    [50, 30],
  ])("stage %i has %i waves", (number, waves) => {
    expect(STAGES[number - 1].waveCount).toBe(waves)
    expect(waveCountForStage(number)).toBe(waves)
  })

  it("reads the stage number from the id", () => {
    expect(stageNumberOf("stage_37")).toBe(37)
    expect(() => stageNumberOf("stage_51")).toThrow()
    expect(() => stageNumberOf("constructor")).toThrow()
  })

  it("does not find ids that are not stages", () => {
    expect(getStageById("constructor")).toBeUndefined()
    expect(getStageById("__proto__")).toBeUndefined()
    expect(getStageById("stage_51")).toBeUndefined()
    expect(getStageById("stage_50")?.stageNumber).toBe(50)
  })
})

describe("markStageCompleted", () => {
  it("unlocks the next stage in order", () => {
    expect(markStageCompleted([STAGE_1], STAGE_1)).toBe(STAGE_2)
    expect(markStageCompleted([STAGE_1, STAGE_2], STAGE_2)).toBe(stageId(3))
  })

  it("returns null when the next stage is already unlocked", () => {
    expect(markStageCompleted([STAGE_1, STAGE_2], STAGE_1)).toBeNull()
  })

  it("returns null after the last stage", () => {
    expect(markStageCompleted([STAGE_1, STAGE_50], STAGE_50)).toBeNull()
  })

  it("returns null for an unknown stage", () => {
    expect(markStageCompleted([STAGE_1], toStageId("stage_99"))).toBeNull()
  })

  it("does not require the completed stage to be unlocked", () => {
    expect(markStageCompleted([STAGE_1], stageId(3))).toBe(stageId(4))
  })

  it("does not change the unlocked list it is given", () => {
    const unlocked = Object.freeze([STAGE_1]) as readonly StageId[]
    expect(() => markStageCompleted(unlocked, STAGE_1)).not.toThrow()
    expect(unlocked).toEqual([STAGE_1])
  })
})
