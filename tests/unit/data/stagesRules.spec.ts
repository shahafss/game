import { describe, expect, it } from "vitest"
// Moved from useStageManager.ts (feature 007 T009). The expectations were written against the old
// code and kept unchanged.
import { evaluateUnlocks, markStageCompleted } from "@/data/stages.rules"
import { stageNumberOf } from "@/data/stages.config"
import { toStageId } from "@/types/ids"
import type { StageId } from "@/types/ids"

const [STAGE_1, STAGE_2, STAGE_3, STAGE_4, STAGE_5] = [1, 2, 3, 4, 5].map((number) =>
  toStageId(`stage_${number}`)
)

// Balance lock (SC-006): stage 2 needs wave 10, stage 3 wave 20, stages 4 and 5 follow the stage
// before them. Today's rule checks "unlocked", not "completed", and cascades within one call.
describe("evaluateUnlocks", () => {
  it.each<[number, StageId[]]>([
    [0, []],
    [9, []],
    [10, [STAGE_2]],
    [19, [STAGE_2]],
    // Reaching wave 20 unlocks stage 3, and stage 4 and 5 follow in the same call: their condition
    // is "the stage before is unlocked", not "completed". This is today's rule and is kept.
    [20, [STAGE_2, STAGE_3, STAGE_4, STAGE_5]],
  ])("from stage 1 only, highest wave %i unlocks %j", (highestWave, expected) => {
    expect(evaluateUnlocks([STAGE_1], highestWave)).toEqual(expected)
  })

  it("does not list a stage that is already unlocked", () => {
    expect(evaluateUnlocks([STAGE_1, STAGE_2], 20)).toEqual([STAGE_3, STAGE_4, STAGE_5])
  })

  it("lists only the stages the highest wave opens when stage 3 is not reached", () => {
    expect(evaluateUnlocks([STAGE_1], 12)).toEqual([STAGE_2])
  })

  it("unlocks stage 4 and 5 for an account that has stage 3 and a low highest wave", () => {
    expect(evaluateUnlocks([STAGE_1, STAGE_2, STAGE_3], 0)).toEqual([STAGE_4, STAGE_5])
  })

  it("returns nothing when every stage is unlocked", () => {
    expect(evaluateUnlocks([STAGE_1, STAGE_2, STAGE_3, STAGE_4, STAGE_5], 50)).toEqual([])
  })
})

describe("markStageCompleted", () => {
  it("unlocks the next stage in order", () => {
    expect(markStageCompleted([STAGE_1], STAGE_1)).toBe(STAGE_2)
    expect(markStageCompleted([STAGE_1, STAGE_2], STAGE_2)).toBe(STAGE_3)
  })

  it("returns null when the next stage is already unlocked", () => {
    expect(markStageCompleted([STAGE_1, STAGE_2], STAGE_1)).toBeNull()
  })

  it("returns null after the last stage", () => {
    expect(markStageCompleted([STAGE_1, STAGE_5], STAGE_5)).toBeNull()
  })

  it("returns null for an unknown stage", () => {
    expect(markStageCompleted([STAGE_1], toStageId("stage_99"))).toBeNull()
  })

  it("does not require the completed stage to be unlocked", () => {
    expect(markStageCompleted([STAGE_1], STAGE_3)).toBe(STAGE_4)
  })
})

describe("stage rules are pure", () => {
  it("does not change the unlocked list it is given", () => {
    const unlocked = Object.freeze([STAGE_1]) as readonly StageId[]

    expect(() => evaluateUnlocks(unlocked, 25)).not.toThrow()
    expect(() => markStageCompleted(unlocked, STAGE_1)).not.toThrow()
    expect(unlocked).toEqual([STAGE_1])
  })

  it("gives the same answer when called twice", () => {
    expect(evaluateUnlocks([STAGE_1], 20)).toEqual(evaluateUnlocks([STAGE_1], 20))
  })
})

// Feature 011 T015 (research R5): the 1-based position of a stage in STAGES.
describe("stageNumberOf", () => {
  it("is the 1-based position of the stage", () => {
    expect(stageNumberOf(STAGE_1)).toBe(1)
    expect(stageNumberOf(STAGE_3)).toBe(3)
    expect(stageNumberOf(STAGE_5)).toBe(5)
  })

  it("throws for an unknown stage", () => {
    expect(() => stageNumberOf(toStageId("stage_99"))).toThrow()
  })
})
