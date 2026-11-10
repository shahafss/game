import { describe, expect, it } from "vitest"
import { DevCombatStats } from "@/game/systems/DevCombatStats"

// Feature 016 T027 (research R13; FR-029): the DEV combat numbers for the dev Performance overlay.

const SECOND_MS = 1_000

describe("DevCombatStats - time to kill", () => {
  it("is the mean of (death - first hit) by type over the kills of the last 60 s", () => {
    const stats = new DevCombatStats()
    // grunt: 2 s and 4 s -> 3 s; shaman: 6 s; elite: 10 s.
    stats.recordKill("grunt", 20 * SECOND_MS, 18 * SECOND_MS)
    stats.recordKill("grunt", 30 * SECOND_MS, 26 * SECOND_MS)
    stats.recordKill("shaman", 40 * SECOND_MS, 34 * SECOND_MS)
    stats.recordKill("elite", 50 * SECOND_MS, 40 * SECOND_MS)

    const payload = stats.snapshot(60 * SECOND_MS, 0)

    expect(payload.ttkMsByType).toEqual({ grunt: 3_000, shaman: 6_000, elite: 10_000 })
  })

  it("leaves out kills older than 60 s of stage time and types with no kill", () => {
    const stats = new DevCombatStats()
    stats.recordKill("grunt", 10 * SECOND_MS, 9 * SECOND_MS)
    stats.recordKill("runner", 70 * SECOND_MS, 69 * SECOND_MS - 500)

    const payload = stats.snapshot(80 * SECOND_MS, 0)

    expect(payload.ttkMsByType).toEqual({ runner: 1_500 })
    expect("grunt" in payload.ttkMsByType).toBe(false)
  })

  it("keeps the kill but not the time when the first hit was never recorded", () => {
    const stats = new DevCombatStats()
    stats.recordKill("brute", 5 * SECOND_MS, -1)

    const payload = stats.snapshot(6 * SECOND_MS, 0)

    expect(payload.ttkMsByType).toEqual({})
    expect(payload.killsPerMinute).toBe(1)
  })

  it("uses a fixed-size buffer per type and drops the oldest time", () => {
    const stats = new DevCombatStats(3)
    // TTK 1 s, 2 s, 3 s, 4 s: with room for 3 the 1 s is gone, so the mean is 3 s.
    for (let kill = 1; kill <= 4; kill++) {
      stats.recordKill("grunt", (10 + kill) * SECOND_MS, (10 + kill) * SECOND_MS - kill * SECOND_MS)
    }

    expect(stats.snapshot(20 * SECOND_MS, 0).ttkMsByType).toEqual({ grunt: 3_000 })
  })
})

describe("DevCombatStats - kills and damage per minute", () => {
  it("counts the kills and the raw damage of the last 60 s of stage time", () => {
    const stats = new DevCombatStats()
    stats.recordKill("grunt", 5 * SECOND_MS, 4 * SECOND_MS)
    stats.recordDamage(100, 5 * SECOND_MS)
    for (let kill = 0; kill < 3; kill++) stats.recordKill("runner", (70 + kill) * SECOND_MS, 69 * SECOND_MS)
    stats.recordDamage(7, 71 * SECOND_MS)
    stats.recordDamage(5, 75 * SECOND_MS)

    const payload = stats.snapshot(80 * SECOND_MS, 0)

    expect(payload.killsPerMinute).toBe(3)
    expect(payload.damageTakenPerMinute).toBe(12)
  })

  it("keeps the numbers when the window is full of one bucket, and forgets them a minute later", () => {
    const stats = new DevCombatStats()
    stats.recordKill("grunt", 1_500, 1_000)
    stats.recordDamage(9, 1_500)

    expect(stats.snapshot(60_000, 0)).toMatchObject({ killsPerMinute: 1, damageTakenPerMinute: 9 })
    expect(stats.snapshot(61_500, 0)).toMatchObject({ killsPerMinute: 0, damageTakenPerMinute: 0 })
  })

  it("reuses its buckets without mixing an old minute into a new one", () => {
    const stats = new DevCombatStats()
    stats.recordKill("grunt", 3 * SECOND_MS, 2 * SECOND_MS)
    // 63 s lands in the same bucket slot as 3 s.
    stats.recordKill("grunt", 63 * SECOND_MS, 62 * SECOND_MS)

    expect(stats.snapshot(64 * SECOND_MS, 0).killsPerMinute).toBe(1)
  })
})

describe("DevCombatStats - snapshot", () => {
  it("builds the run:dev-combat payload with the bolts alive", () => {
    const stats = new DevCombatStats()
    stats.recordKill("shaman", 10 * SECOND_MS, 8 * SECOND_MS)
    stats.recordDamage(4, 10 * SECOND_MS)

    expect(stats.snapshot(12 * SECOND_MS, 37)).toEqual({
      ttkMsByType: { shaman: 2_000 },
      killsPerMinute: 1,
      damageTakenPerMinute: 4,
      boltsAlive: 37,
    })
  })

  it("counts a boss as nothing (bosses die on their own path)", () => {
    const stats = new DevCombatStats()
    stats.recordKill("boss", 10 * SECOND_MS, 8 * SECOND_MS)
    expect(stats.snapshot(12 * SECOND_MS, 0).killsPerMinute).toBe(0)
  })
})
