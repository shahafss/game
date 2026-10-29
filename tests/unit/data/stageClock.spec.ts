import { describe, expect, it } from "vitest"
import {
  BOSS_WARNING_MS,
  advanceClock,
  clockDisplay,
  DEBUG_SPEEDS,
  createClock,
  formatStageTime,
  jumpTo,
  minuteJumpTarget,
  nextBossJumpTarget,
  onBossKilled,
} from "@/data/stageClock.rules"

// Feature 015 T003 (research R1; data-model.md "Stage clock"; FR-003, FR-010, FR-031, FR-047).
describe("createClock", () => {
  it("starts at 0 in the playing phase with no boss", () => {
    expect(createClock()).toEqual({
      stageTimeMs: 0,
      phase: "playing",
      bossIndex: 0,
      bossesKilled: 0,
    })
  })

  it("takes initial overrides", () => {
    expect(createClock({ stageTimeMs: 1_000 }).stageTimeMs).toBe(1_000)
  })
})

describe("advanceClock", () => {
  it("advances the stage time while playing", () => {
    const clock = createClock()
    expect(advanceClock(clock, 1_000, 1)).toBe("none")
    expect(clock.stageTimeMs).toBe(1_000)
    expect(clock.phase).toBe("playing")
  })

  it("stops exactly on a boss time and starts the boss fight", () => {
    const clock = createClock({ stageTimeMs: 299_500 })
    expect(advanceClock(clock, 1_000, 1)).toBe("bossStart")
    expect(clock.stageTimeMs).toBe(300_000)
    expect(clock.phase).toBe("bossFight")
    expect(clock.bossIndex).toBe(1)
  })

  it("does not advance in a boss fight", () => {
    const clock = createClock({ stageTimeMs: 299_500 })
    advanceClock(clock, 1_000, 1)
    expect(advanceClock(clock, 5_000, 1)).toBe("none")
    expect(clock.stageTimeMs).toBe(300_000)
    expect(clock.phase).toBe("bossFight")
  })

  it("starts the last boss at the end of the stage", () => {
    const clock = createClock({ stageTimeMs: 599_000, bossIndex: 1, bossesKilled: 1 })
    advanceClock(clock, 2_000, 1)
    expect(clock.stageTimeMs).toBe(600_000)
    expect(clock.bossIndex).toBe(2)
    const last = createClock({ stageTimeMs: 899_900, bossIndex: 2, bossesKilled: 2 })
    expect(advanceClock(last, 500, 1)).toBe("bossStart")
    expect(last.stageTimeMs).toBe(900_000)
    expect(last.bossIndex).toBe(3)
  })

  it("does not start a second boss on the same boss time after it is killed", () => {
    const clock = createClock({ stageTimeMs: 299_900 })
    advanceClock(clock, 500, 1)
    onBossKilled(clock)
    expect(advanceClock(clock, 500, 1)).toBe("none")
    expect(clock.stageTimeMs).toBe(300_500)
  })
})

describe("onBossKilled", () => {
  it("resumes play after bosses 1 and 2 and raises bossesKilled", () => {
    const clock = createClock({ stageTimeMs: 299_900 })
    advanceClock(clock, 500, 1)
    expect(onBossKilled(clock)).toBe("resume")
    expect(clock.bossesKilled).toBe(1)
    expect(clock.phase).toBe("playing")
    advanceClock(clock, 299_900, 1)
    expect(clock.stageTimeMs).toBe(599_900)
    advanceClock(clock, 500, 1)
    expect(onBossKilled(clock)).toBe("resume")
    expect(clock.bossesKilled).toBe(2)
  })

  it("reports victory after boss 3", () => {
    const clock = createClock({ stageTimeMs: 899_900, bossIndex: 2, bossesKilled: 2 })
    advanceClock(clock, 500, 1)
    expect(onBossKilled(clock)).toBe("victory")
    expect(clock.bossesKilled).toBe(3)
  })

  it("does nothing on a second call after the victory", () => {
    const clock = createClock({ stageTimeMs: 899_900, bossIndex: 2, bossesKilled: 2 })
    advanceClock(clock, 500, 1)
    expect(onBossKilled(clock)).toBe("victory")

    expect(onBossKilled(clock)).toBe("victory")
    expect(clock.bossesKilled).toBe(3)
    expect(clock.phase).toBe("bossFight")
  })

  it("ignores a kill report outside a boss fight", () => {
    const clock = createClock({ stageTimeMs: 1_000 })
    expect(onBossKilled(clock)).toBe("resume")
    expect(clock).toEqual({ stageTimeMs: 1_000, phase: "playing", bossIndex: 0, bossesKilled: 0 })
    const afterLast = createClock({ stageTimeMs: 899_900, bossIndex: 3, bossesKilled: 3 })
    expect(onBossKilled(afterLast)).toBe("resume")
    expect(afterLast.bossesKilled).toBe(3)
  })
})

describe("clockDisplay", () => {
  it("warns for the last 10 seconds before a boss", () => {
    expect(BOSS_WARNING_MS).toBe(10_000)
    expect(clockDisplay(createClock({ stageTimeMs: 289_999 }), 1)).toBe("playing")
    expect(clockDisplay(createClock({ stageTimeMs: 290_000 }), 1)).toBe("bossWarning")
    expect(clockDisplay(createClock({ stageTimeMs: 299_999 }), 1)).toBe("bossWarning")
  })

  it("shows the boss fight during the fight", () => {
    const clock = createClock({ stageTimeMs: 299_900 })
    advanceClock(clock, 500, 1)
    expect(clockDisplay(clock, 1)).toBe("bossFight")
  })

  it("is playing otherwise, also right after a boss", () => {
    expect(clockDisplay(createClock(), 1)).toBe("playing")
    const clock = createClock({ stageTimeMs: 299_900 })
    advanceClock(clock, 500, 1)
    onBossKilled(clock)
    expect(clockDisplay(clock, 1)).toBe("playing")
  })

  it("warns before the second and third boss too", () => {
    expect(clockDisplay(createClock({ stageTimeMs: 595_000, bossIndex: 1 }), 1)).toBe("bossWarning")
    expect(clockDisplay(createClock({ stageTimeMs: 895_000, bossIndex: 2 }), 1)).toBe("bossWarning")
  })
})

describe("jumpTo (dev only)", () => {
  it("sets the time and marks the passed bosses without counting kills", () => {
    const clock = createClock()
    jumpTo(clock, 650_000, 1)
    expect(clock.stageTimeMs).toBe(650_000)
    expect(clock.bossIndex).toBe(2)
    expect(clock.bossesKilled).toBe(0)
    expect(clock.phase).toBe("playing")
  })

  it("does not pass a boss whose time equals the target", () => {
    const clock = createClock()
    jumpTo(clock, 290_000, 1)
    expect(clock.bossIndex).toBe(0)
    expect(advanceClock(clock, 10_000, 1)).toBe("bossStart")
  })
})

describe("formatStageTime", () => {
  it("formats minutes and seconds", () => {
    expect(formatStageTime(0)).toBe("00:00")
    expect(formatStageTime(65_400)).toBe("01:05")
    expect(formatStageTime(900_000)).toBe("15:00")
  })
})

// Feature 015 T032 (research R14; FR-047a): the dev panel's jump targets and speeds.
describe("nextBossJumpTarget", () => {
  it("is the start of the next boss warning: the first boss time after t, minus the warning", () => {
    expect(nextBossJumpTarget(1, 120_000)).toBe(290_000)
  })

  it("is null when already in the warning", () => {
    expect(nextBossJumpTarget(1, 295_000)).toBeNull()
    expect(nextBossJumpTarget(1, 290_000)).toBeNull()
  })

  it("moves on to the next boss once the boss time is reached", () => {
    expect(nextBossJumpTarget(1, 300_000)).toBe(590_000)
  })

  it("is null in the last warning and after the last boss", () => {
    expect(nextBossJumpTarget(1, 895_000)).toBeNull()
    expect(nextBossJumpTarget(1, 899_999)).toBeNull()
  })
})

describe("minuteJumpTarget", () => {
  it("adds one minute", () => {
    expect(minuteJumpTarget(1, 120_000)).toBe(180_000)
  })

  it("clamps to the last millisecond of the stage and is null there", () => {
    expect(minuteJumpTarget(1, 870_000)).toBe(899_999)
    expect(minuteJumpTarget(1, 899_999)).toBeNull()
  })
})

describe("DEBUG_SPEEDS", () => {
  it("is x1, x2, x4", () => {
    expect([...DEBUG_SPEEDS]).toEqual([1, 2, 4])
  })
})
