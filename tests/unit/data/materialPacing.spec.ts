import { describe, expect, it } from "vitest"
import {
  materialDropChance,
  materialDropScales,
  scrollRankOdds,
  stageWaveTable,
} from "@/data/materialDrops.rules"
import { UPGRADE_STEPS } from "@/data/upgrade.config"

// Feature 012 T012 (research R18, FR-005d, SC-006): the pacing target. The assumptions are named
// constants here and nowhere else; a retune that leaves the target fails this test.

// Measured by the user 2026-10-22.
const SECONDS_PER_WAVE = 22
const WIN_RATE = 0.5
const HOURS_PER_DAY = 1
const REFERENCE_STAGE = 5
const MINUTES_PER_WAVE = SECONDS_PER_WAVE / 60

interface RunExpectation {
  scrolls: number
  minutes: number
}

/** R18's lost-run model: death wave `d` uniform over 1..waveCount. */
const lostRun = (stage: number, deathWave: number): RunExpectation => {
  const table = stageWaveTable(`stage_${stage}`, "normal")
  const scales = materialDropScales(stage, table, "normal", 1)
  let scrolls = 0
  for (const definition of table) {
    if (definition.wave > deathWave) break
    const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      const drops =
        definition.quantity *
        (entry.weight / totalWeight) *
        materialDropChance(scales, "scroll", entry.archetype, definition.wave)
      if (entry.archetype === "boss") {
        // A boss wave's chest never counts for the wave the hero dies in.
        if (definition.wave < deathWave) scrolls += drops
      } else {
        scrolls += definition.wave < deathWave ? drops : drops / 2
      }
    }
  }
  return { scrolls, minutes: (deathWave - 0.5) * MINUTES_PER_WAVE }
}

const wonRun = (stage: number): RunExpectation => {
  const table = stageWaveTable(`stage_${stage}`, "normal")
  const scales = materialDropScales(stage, table, "normal", 1)
  let scrolls = 0
  for (const definition of table) {
    const totalWeight = definition.composition.reduce((sum, entry) => sum + entry.weight, 0)
    for (const entry of definition.composition) {
      scrolls +=
        definition.quantity *
        (entry.weight / totalWeight) *
        materialDropChance(scales, "scroll", entry.archetype, definition.wave)
    }
  }
  return { scrolls, minutes: table.length * MINUTES_PER_WAVE }
}

/** Expected scrolls and minutes of one frontier run: a win with WIN_RATE, else a lost run. */
const averageRun = (stage: number): RunExpectation => {
  const waveCount = stageWaveTable(`stage_${stage}`, "normal").length
  const won = wonRun(stage)
  let lostScrolls = 0
  let lostMinutes = 0
  for (let deathWave = 1; deathWave <= waveCount; deathWave++) {
    const lost = lostRun(stage, deathWave)
    lostScrolls += lost.scrolls / waveCount
    lostMinutes += lost.minutes / waveCount
  }
  return {
    scrolls: WIN_RATE * won.scrolls + (1 - WIN_RATE) * lostScrolls,
    minutes: WIN_RATE * won.minutes + (1 - WIN_RATE) * lostMinutes,
  }
}

/** Mean scrolls to climb from +0 to `target` (R6): U(L) = (c(L) + (1 - p) d U(L - 1)) / p, summed. */
const meanScrollsTo = (target: number): number => {
  let total = 0
  let previous = 0
  for (let level = 1; level <= target; level++) {
    const step = UPGRADE_STEPS[level - 1]
    const climb =
      (step.scrolls + (1 - step.successChance) * step.levelDropChance * previous) /
      step.successChance
    total += climb
    previous = climb
  }
  return total
}

describe("pacing (R18)", () => {
  const run = averageRun(REFERENCE_STAGE)
  const lowShare = scrollRankOdds(REFERENCE_STAGE).low
  const lowPerHour = (lowShare * run.scrolls * 60) / run.minutes
  const daysTo = (target: number): number => meanScrollsTo(target) / (lowPerHour * HOURS_PER_DAY)

  it("gives about 2.99 Low scrolls per hour on stage 5", () => {
    expect(lowPerHour).toBeGreaterThan(2.97)
    expect(lowPerHour).toBeLessThan(3.01)
  })

  it("derives the mean scrolls to +10 and +15 from UPGRADE_STEPS (26.3 and 224.7)", () => {
    expect(meanScrollsTo(10)).toBeCloseTo(26.3, 1)
    expect(meanScrollsTo(15)).toBeCloseTo(224.7, 1)
  })

  it("takes 9 days (+-15%) to +10 and 75 days (+-15%) to +15 with a common item", () => {
    expect(daysTo(10)).toBeGreaterThan(9 * 0.85)
    expect(daysTo(10)).toBeLessThan(9 * 1.15)
    expect(daysTo(15)).toBeGreaterThan(75 * 0.85)
    expect(daysTo(15)).toBeLessThan(75 * 1.15)
    expect(daysTo(10)).toBeCloseTo(8.8, 0)
    expect(daysTo(15)).toBeCloseTo(75.1, 0)
  })

  it("gives 0.153 Low scrolls per full stage-1 run", () => {
    expect(Math.abs(wonRun(1).scrolls * scrollRankOdds(1).low - 0.153)).toBeLessThan(0.005)
  })
})
