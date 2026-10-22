import { describe, expect, it } from "vitest"
import {
  BREAK_DURATION_MS,
  HARD_INTERVAL_MIN_MS,
  HARD_INTERVAL_MULTIPLIER,
  HARD_QUANTITY_MULTIPLIER,
  MAX_BATCH,
  buildWaveDefinition,
  effectiveWaveDefinition,
} from "@/data/waves.config"

// Feature 007 T008 (research R5): the spawn rules live in src/data so the server's run limits use
// exactly what SpawnDirector uses. The numbers are the ones SpawnDirector had inline before.

describe("spawn rule constants", () => {
  it("keeps today's values", () => {
    expect(MAX_BATCH).toBe(5)
    expect(BREAK_DURATION_MS).toBe(3_000)
    expect(HARD_QUANTITY_MULTIPLIER).toBe(5)
    expect(HARD_INTERVAL_MULTIPLIER).toBe(0.4)
    expect(HARD_INTERVAL_MIN_MS).toBe(60)
  })
})

describe("effectiveWaveDefinition", () => {
  it("is the plain wave definition on normal", () => {
    for (const wave of [1, 2, 5, 9, 10, 15, 20, 29]) {
      expect(effectiveWaveDefinition(wave, "normal")).toEqual(buildWaveDefinition(wave))
    }
  })

  it.each<[number, number, number, number, number]>([
    // wave, normal quantity, normal interval, hard quantity, hard interval (ms)
    [1, 26, 775, 130, 310], // round(775 * 0.4) = 310
    [2, 32, 750, 160, 300],
    [5, 41, 675, 205, 270], // elite wave: round(50 * 0.8) + 1 = 41
  ])(
    "wave %i: normal %i at %i ms becomes hard %i at %i ms",
    (wave, normalQuantity, normalInterval, hardQuantity, hardInterval) => {
      const normal = effectiveWaveDefinition(wave, "normal")
      const hard = effectiveWaveDefinition(wave, "hard")

      expect([normal.quantity, normal.spawnIntervalMs]).toEqual([normalQuantity, normalInterval])
      expect([hard.quantity, hard.spawnIntervalMs]).toEqual([hardQuantity, hardInterval])
    }
  )

  it("keeps everything but quantity and interval from the base definition on hard", () => {
    const hard = effectiveWaveDefinition(15, "hard")
    const normal = buildWaveDefinition(15)

    expect(hard.wave).toBe(normal.wave)
    expect(hard.composition).toEqual(normal.composition)
    expect(hard.isEliteWave).toBe(normal.isEliteWave)
    expect(hard.isBossWave).toBe(normal.isBossWave)
  })

  it("raises a hard interval below 60 ms to 60 ms", () => {
    // wave 29 normal interval is 120 ms (clamped), 120 * 0.4 = 48
    expect(buildWaveDefinition(29).spawnIntervalMs).toBe(120)
    expect(effectiveWaveDefinition(29, "hard").spawnIntervalMs).toBe(60)
  })

  it("gives a hard boss wave 5 bosses at a 60 ms interval", () => {
    const hard = effectiveWaveDefinition(10, "hard")
    expect(hard.quantity).toBe(5)
    expect(hard.spawnIntervalMs).toBe(60)
    expect(effectiveWaveDefinition(10, "normal").quantity).toBe(1)
  })

  it("does not change the base definition it is built from", () => {
    const before = buildWaveDefinition(3)
    effectiveWaveDefinition(3, "hard")
    expect(buildWaveDefinition(3)).toEqual(before)
  })
})
