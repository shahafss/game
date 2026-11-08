import { describe, expect, it } from "vitest"
import {
  SPLITTER_COPY_OFFSETS,
  blastHits,
  bomberStep,
  composeRangedVelocity,
  gearChanceShare,
  shamanFireStep,
  shieldBlocks,
  splitShare,
  splitterCopyStats,
  swarmerOffsets,
  turnToward,
} from "@/data/enemyBehaviour.rules"
import { ENEMY_ARCHETYPES } from "@/data/enemies.config"
import {
  BOMBER_FLASH_MS,
  SHAMAN_FIRE_INTERVAL_MS,
  SPLITTER_COPIES,
  SPLITTER_COPY_OFFSET_PX,
  SWARMER_GROUP_MAX,
  SWARMER_GROUP_RADIUS_PX,
} from "@/data/enemyTypes.config"

const deg = (degrees: number): number => (degrees * Math.PI) / 180

describe("composeRangedVelocity", () => {
  const velocity = { vx: 0, vy: 0 }

  // Rewritten (old: chase velocity was exactly (50, 0) with push (7, 7)).
  // Reason: user decision 2026-10-30: chasing shamans get the separation push.
  it("chases beyond the keep distance at speed plus the separation push", () => {
    composeRangedVelocity(300, 0, 300 * 300, 50, 7, 7, velocity)
    expect(velocity.vx).toBeCloseTo(50 + 7)
    expect(velocity.vy).toBeCloseTo(0 + 7)
    composeRangedVelocity(300, 0, 300 * 300, 50, 0, 0, velocity)
    expect(velocity.vx).toBeCloseTo(50)
    expect(velocity.vy).toBeCloseTo(0)
  })

  it("retreats directly away below the retreat threshold, never faster than speed", () => {
    composeRangedVelocity(0, 100, 100 * 100, 50, 9, 9, velocity)
    expect(velocity.vx).toBeCloseTo(0)
    expect(velocity.vy).toBeCloseTo(-50)
    expect(Math.hypot(velocity.vx, velocity.vy)).toBeLessThanOrEqual(50 + 1e-9)
  })

  it("uses the separation push only in between", () => {
    composeRangedVelocity(230, 0, 230 * 230, 50, 3, -4, velocity)
    expect(velocity.vx).toBe(3)
    expect(velocity.vy).toBe(-4)
  })

  it("does not produce NaN when standing on the hero", () => {
    composeRangedVelocity(0, 0, 0, 50, 0, 0, velocity)
    expect(Number.isFinite(velocity.vx)).toBe(true)
    expect(Number.isFinite(velocity.vy)).toBe(true)
  })
})

describe("bomberStep", () => {
  it("stays in approach while beyond 60 px", () => {
    const state = { state: "approach" as "approach" | "priming", remainingMs: 0 }
    expect(bomberStep(state, 61 * 61, 16, false)).toBe("none")
    expect(state.state).toBe("approach")
  })

  it("starts priming with 800 ms at 60 px or closer", () => {
    const state = { state: "approach" as "approach" | "priming", remainingMs: 0 }
    expect(bomberStep(state, 60 * 60, 16, false)).toBe("none")
    expect(state.state).toBe("priming")
    expect(state.remainingMs).toBe(BOMBER_FLASH_MS)
  })

  it("returns blast exactly on the frame the time runs out", () => {
    const state = { state: "priming" as "approach" | "priming", remainingMs: 800 }
    expect(bomberStep(state, 10, 799, false)).toBe("none")
    expect(state.remainingMs).toBe(1)
    expect(bomberStep(state, 10, 1, false)).toBe("blast")
  })

  it("does not count down on frozen frames", () => {
    const state = { state: "priming" as "approach" | "priming", remainingMs: 500 }
    expect(bomberStep(state, 10, 1000, true)).toBe("none")
    expect(state.remainingMs).toBe(500)
  })

  it("keeps priming after the hero walks away", () => {
    const state = { state: "priming" as "approach" | "priming", remainingMs: 400 }
    expect(bomberStep(state, 500 * 500, 100, false)).toBe("none")
    expect(state.state).toBe("priming")
    expect(state.remainingMs).toBe(300)
  })
})

describe("blastHits", () => {
  it("hits at 79 and 80 px, not at 81 px", () => {
    expect(blastHits(79, 0)).toBe(true)
    expect(blastHits(0, 80)).toBe(true)
    expect(blastHits(81, 0)).toBe(false)
  })
})

describe("shamanFireStep", () => {
  it("accumulates and fires at the interval in range, then resets", () => {
    const state = { timerMs: 0 }
    expect(shamanFireStep(state, 100 * 100, SHAMAN_FIRE_INTERVAL_MS - 1, false)).toBe("none")
    expect(shamanFireStep(state, 100 * 100, 1, false)).toBe("fire")
    expect(state.timerMs).toBe(0)
  })

  it("does not accumulate while frozen", () => {
    const state = { timerMs: 100 }
    expect(shamanFireStep(state, 100 * 100, 5000, true)).toBe("none")
    expect(state.timerMs).toBe(100)
  })

  it("holds at the full timer out of range and fires as soon as in range", () => {
    const state = { timerMs: 0 }
    expect(shamanFireStep(state, 400 * 400, 10_000, false)).toBe("none")
    expect(state.timerMs).toBe(SHAMAN_FIRE_INTERVAL_MS)
    expect(shamanFireStep(state, 320 * 320, 16, false)).toBe("fire")
    expect(state.timerMs).toBe(0)
  })
})

describe("turnToward", () => {
  it("turns at most 90 degrees per second times dt", () => {
    const result = turnToward(0, deg(170), Math.PI / 2, 0.5)
    expect(result).toBeCloseTo(deg(45))
  })

  it("takes the short way across plus/minus PI", () => {
    expect(turnToward(deg(178), deg(-170), Math.PI / 2, 0.05)).toBeCloseTo(deg(-177.5))
    expect(turnToward(deg(-178), deg(170), Math.PI / 2, 0.05)).toBeCloseTo(deg(177.5))
  })

  it("reaches the target without overshoot", () => {
    expect(turnToward(0, deg(10), Math.PI / 2, 1)).toBeCloseTo(deg(10))
    expect(turnToward(deg(10), deg(10), Math.PI / 2, 1)).toBeCloseTo(deg(10))
  })

  it("returns an angle in (-PI, PI]", () => {
    const result = turnToward(deg(179), deg(-179), Math.PI / 2, 1)
    expect(result).toBeGreaterThan(-Math.PI)
    expect(result).toBeLessThanOrEqual(Math.PI)
  })
})

describe("shieldBlocks", () => {
  it("blocks a projectile coming at the front", () => {
    expect(shieldBlocks(0, -1, 0)).toBe(true)
  })

  it("blocks within 59 degrees and not at 61 degrees, on both sides", () => {
    // A projectile arriving from angle a (relative to the facing) travels along -(cos a, sin a).
    const arrivingFrom = (angle: number): boolean =>
      shieldBlocks(0, -Math.cos(deg(angle)), -Math.sin(deg(angle)))
    expect(arrivingFrom(59)).toBe(true)
    expect(arrivingFrom(-59)).toBe(true)
    expect(arrivingFrom(61)).toBe(false)
    expect(arrivingFrom(-61)).toBe(false)
  })

  it("does not block from behind", () => {
    expect(shieldBlocks(0, 1, 0)).toBe(false)
  })

  it("accounts for the facing", () => {
    expect(shieldBlocks(Math.PI / 2, 0, -1)).toBe(true)
    expect(shieldBlocks(Math.PI / 2, 0, 1)).toBe(false)
  })

  it("does not block a zero direction", () => {
    expect(shieldBlocks(0, 0, 0)).toBe(false)
  })
})

describe("splitShare", () => {
  it("puts the remainder on the last copy", () => {
    expect([0, 1, 2].map((index) => splitShare(5, 3, index))).toEqual([1, 1, 3])
    expect([0, 1, 2].map((index) => splitShare(6, 3, index))).toEqual([2, 2, 2])
  })

  it("always sums to the total", () => {
    for (let total = 0; total <= 20; total++) {
      let sum = 0
      for (let index = 0; index < 3; index++) sum += splitShare(total, 3, index)
      expect(sum).toBe(total)
    }
  })
})

describe("SPLITTER_COPY_OFFSETS", () => {
  it("has 3 points at 24 px", () => {
    expect(SPLITTER_COPY_OFFSETS).toHaveLength(SPLITTER_COPIES)
    for (const offset of SPLITTER_COPY_OFFSETS) {
      expect(Math.hypot(offset.x, offset.y)).toBeCloseTo(SPLITTER_COPY_OFFSET_PX)
    }
  })
})

describe("swarmerOffsets", () => {
  it("writes count points within the group radius", () => {
    const outX = new Float32Array(SWARMER_GROUP_MAX)
    const outY = new Float32Array(SWARMER_GROUP_MAX)
    swarmerOffsets(10, outX, outY)
    for (let index = 0; index < 10; index++) {
      expect(Math.hypot(outX[index], outY[index])).toBeLessThanOrEqual(
        SWARMER_GROUP_RADIUS_PX + 1e-3
      )
    }
  })

  it("gives distinct points and the same output on every call", () => {
    const firstX = new Float32Array(SWARMER_GROUP_MAX)
    const firstY = new Float32Array(SWARMER_GROUP_MAX)
    const secondX = new Float32Array(SWARMER_GROUP_MAX)
    const secondY = new Float32Array(SWARMER_GROUP_MAX)
    swarmerOffsets(12, firstX, firstY)
    swarmerOffsets(12, secondX, secondY)
    expect(Array.from(secondX)).toEqual(Array.from(firstX))
    expect(Array.from(secondY)).toEqual(Array.from(firstY))
    const keys = new Set<string>()
    for (let index = 0; index < 12; index++) keys.add(`${firstX[index]},${firstY[index]}`)
    expect(keys.size).toBe(12)
  })
})

describe("gearChanceShare", () => {
  it("is 0 for the splitter, a third for a copy, and 1 for every other type", () => {
    expect(gearChanceShare("splitter")).toBe(0)
    expect(gearChanceShare("splitterCopy")).toBeCloseTo(1 / 3)
    for (const archetype of ENEMY_ARCHETYPES) {
      if (archetype === "splitter" || archetype === "splitterCopy") continue
      expect(gearChanceShare(archetype)).toBe(1)
    }
  })
})

describe("splitterCopyStats", () => {
  const scaledCopy = { hp: 1, damage: 7, moveSpeed: 120, xpValue: 1, goldValue: 2 }

  it("takes 30% of the parent HP and splits XP and gold with the remainder on the last copy", () => {
    const stats = [0, 1, 2].map((index) => splitterCopyStats(1_000, 5, 6, scaledCopy, index))
    expect(stats.map((entry) => entry.hp)).toEqual([300, 300, 300])
    expect(stats.map((entry) => entry.xpValue)).toEqual([1, 1, 3])
    expect(stats.map((entry) => entry.goldValue)).toEqual([2, 2, 2])
  })

  it("takes damage and speed from the scaled copy stats", () => {
    const stats = splitterCopyStats(100, 5, 6, scaledCopy, 0)
    expect(stats.damage).toBe(7)
    expect(stats.moveSpeed).toBe(120)
  })
})
