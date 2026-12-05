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
  stageTierIndex,
} from "@/data/stages.config"
import { LOOK_IDS } from "@/data/stageLooks.config"
import { DEFAULT_HEAL_SCHEDULE } from "@/data/healing.config"
import { healScheduleIsValid } from "@/data/healing.rules"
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

  // feature 020: theme arc (FR-003, US4): Sunlit Meadow to Dark Crypt.
  it.each<[number, string]>([
    [1, "Sunlit Meadow"],
    [2, "Autumn Forest"],
    [5, "Dark Crypt"],
    [6, "Sunlit Meadow II"],
    [11, "Sunlit Meadow III"],
    [21, "Sunlit Meadow V"],
    [50, "Dark Crypt X"],
  ])("names stage %i %s", (number, name) => {
    expect(getStageById(`stage_${number}`)?.name).toBe(name)
  })

  // feature 020: theme arc. The descriptions of the five themes (data-model.md "Stage").
  it.each<[number, string]>([
    [1, "A bright, quiet meadow. A good place to begin your legend."],
    [2, "Falling leaves hide what stalks between the trees."],
    [3, "A steaming jungle where every vine might bite."],
    [4, "A frozen mountain pass only the hardy cross."],
    [5, "The dark halls below, home of the true evil."],
  ])("describes stage %i as its theme", (number, description) => {
    expect(getStageById(`stage_${number}`)?.description).toBe(description)
  })

  it("describes a repeated tier like the theme's first stage", () => {
    expect(getStageById("stage_6")?.description).toBe(getStageById("stage_1")?.description)
    expect(getStageById("stage_50")?.description).toBe(getStageById("stage_5")?.description)
  })

  // feature 020: look id replaces the unused background (FR-001, FR-002).
  it("gives every stage the look of its theme and no background", () => {
    expect(LOOK_IDS).toEqual([
      "sunlitMeadow",
      "autumnForest",
      "emeraldJungle",
      "frostpeakPass",
      "darkCrypt",
    ])
    STAGES.forEach((stage, index) => {
      expect(stage.lookId).toBe(LOOK_IDS[index % 5])
      expect("background" in stage).toBe(false)
    })
  })

  it.each<[number, number]>([
    [1, 0],
    [5, 0],
    [6, 1],
    [46, 9],
    [50, 9],
  ])("puts stage %i in tier index %i", (number, tierIndex) => {
    expect(stageTierIndex(number)).toBe(tierIndex)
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

// Feature 043 T001 (FR-004 to FR-006, SC-002): every stage carries the default, valid heal schedule.
describe("stage heal schedule", () => {
  it.each(STAGES.map((stage) => [stage.stageNumber, stage] as const))(
    "stage %i carries the default valid schedule",
    (stageNumber, stage) => {
      expect(stage.healSchedule).toEqual(DEFAULT_HEAL_SCHEDULE)
      expect(
        healScheduleIsValid(stage.healSchedule, bossTimesMs(stageNumber), stageLengthMs(stageNumber))
      ).toBe(true)
    }
  )
})
