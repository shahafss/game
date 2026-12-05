import { describe, it, expect } from "vitest"
import { toStageId } from "@/types/ids"
import { isHardUnlocked, shownDifficulty } from "@/data/hardLock.rules"

// Feature 042 (T001; data-model "Hard lock rule"): Hard opens on a stage only after a Normal win on it.

const STAGE_1 = toStageId("stage_1")
const STAGE_2 = toStageId("stage_2")
const STAGE_50 = toStageId("stage_50")

describe("isHardUnlocked", () => {
  it("is locked everywhere on an empty list", () => {
    expect(isHardUnlocked([], STAGE_1)).toBe(false)
    expect(isHardUnlocked([], STAGE_50)).toBe(false)
  })

  it("unlocks a listed stage and keeps its neighbour locked", () => {
    expect(isHardUnlocked([STAGE_1], STAGE_1)).toBe(true)
    expect(isHardUnlocked([STAGE_1], STAGE_2)).toBe(false)
  })

  it("unlocks stage 50 when it is listed", () => {
    expect(isHardUnlocked([STAGE_50], STAGE_50)).toBe(true)
  })
})

describe("shownDifficulty", () => {
  it("shows Normal when Normal is selected, won or not", () => {
    expect(shownDifficulty("normal", STAGE_1, [])).toBe("normal")
    expect(shownDifficulty("normal", STAGE_1, [STAGE_1])).toBe("normal")
  })

  it("shows Normal when Hard is selected but the stage is not won", () => {
    expect(shownDifficulty("hard", STAGE_1, [])).toBe("normal")
    expect(shownDifficulty("hard", STAGE_2, [STAGE_1])).toBe("normal")
  })

  it("shows Hard when Hard is selected and the stage is won", () => {
    expect(shownDifficulty("hard", STAGE_1, [STAGE_1])).toBe("hard")
  })
})
