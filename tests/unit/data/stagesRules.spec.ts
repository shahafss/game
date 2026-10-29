import { describe, expect, it } from "vitest"
import { markStageCompleted } from "@/data/stages.rules"
import {
  BOSS_COUNT,
  STAGES,
  STAGE_COUNT,
  STAGE_LENGTH_MS,
  bossTimesMs,
  bossesReachedBy,
  getStageById,
  stageLengthMs,
  stageNumberOf,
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

  // feature 015: waves replaced by stage time. The per-stage wave-count cases (10 to 30 waves) are
  // gone with `waveCountForStage`; every stage now has the same length (see "stage length" below).
  it("has no wave count on any stage (FR-002, FR-039)", () => {
    for (const stage of STAGES) expect(Object.keys(stage)).not.toContain("waveCount")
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

// Feature 015 T003 (research R1; FR-002, FR-003, FR-010): every stage lasts 15 minutes of stage time
// with a boss at 5, 10 and 15 minutes.
describe("stage length and boss minutes", () => {
  it("lasts 900,000 ms on every stage, with 3 bosses", () => {
    expect(STAGE_LENGTH_MS).toBe(900_000)
    expect(BOSS_COUNT).toBe(3)
    for (const stage of [1, 20, 50]) expect(stageLengthMs(stage)).toBe(900_000)
    for (const stage of STAGES) expect(stage.stageLengthMs).toBe(900_000)
  })

  it("puts the bosses at 5, 10 and 15 minutes", () => {
    expect(bossTimesMs(1)).toEqual([300_000, 600_000, 900_000])
    expect(bossTimesMs(50)).toEqual([300_000, 600_000, 900_000])
  })

  it("returns the same frozen tuple for a stage every time (no per-frame allocation)", () => {
    const first = bossTimesMs(7)

    expect(bossTimesMs(7)).toBe(first)
    expect(Object.isFrozen(first)).toBe(true)
  })

  it("counts the bosses whose time has been reached", () => {
    expect(bossesReachedBy(1, 0)).toBe(0)
    expect(bossesReachedBy(1, 299_999)).toBe(0)
    expect(bossesReachedBy(1, 300_000)).toBe(1)
    expect(bossesReachedBy(1, 599_999)).toBe(1)
    expect(bossesReachedBy(1, 600_000)).toBe(2)
    expect(bossesReachedBy(1, 900_000)).toBe(3)
  })
})
