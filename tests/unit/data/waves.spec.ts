import { describe, expect, it } from "vitest"
import {
  BOSS_WAVE_COMPANY_SHARE,
  BREAK_DURATION_MS,
  ENEMY_ARCHETYPE_STATS,
  ENEMY_HP_MULTIPLIER,
  ENEMY_START_STAGE,
  HARD_INTERVAL_MIN_MS,
  HARD_INTERVAL_MULTIPLIER,
  HARD_MAX_BOSSES,
  HARD_QUANTITY_MULTIPLIER,
  MAX_BATCH,
  SPAWN_INTERVAL_FLOOR_MS,
  STAGE_COUNT_CAP,
  STAGE_COUNT_GROWTH,
  STAGE_DAMAGE_GROWTH,
  STAGE_HP_GROWTH,
  STAGE_SPEED_CAP,
  STAGE_SPEED_GROWTH,
  buildWaveDefinition,
  compositionForWave,
  effectiveWaveDefinition,
  scaleEnemyStats,
  spawnBatchSize,
  stageCountMultiplier,
  stageDamageScale,
  stageHpScale,
} from "@/data/waves.config"
import type { WaveDefinition } from "@/data/waves.config"
import { STAGE_COUNT, waveCountForStage } from "@/data/stages.config"
import type { Difficulty } from "@/types/stages"

// Feature 007 T008 (research R5): the spawn rules live in src/data so the server's run limits use
// exactly what SpawnDirector uses. Feature 013 T003 (research R2): every wave function takes the
// stage number; boss waves have company; stats and counts grow per stage.

const STAGE_NUMBERS = Array.from({ length: STAGE_COUNT }, (_, index) => index + 1)

describe("spawn rule constants", () => {
  it("keeps today's values", () => {
    expect(MAX_BATCH).toBe(5)
    expect(BREAK_DURATION_MS).toBe(3_000)
    expect(HARD_QUANTITY_MULTIPLIER).toBe(5)
    expect(HARD_INTERVAL_MULTIPLIER).toBe(0.4)
    expect(HARD_INTERVAL_MIN_MS).toBe(60)
  })

  it("has the stage scaling constants of research R2", () => {
    expect(STAGE_COUNT_GROWTH).toBe(0.04)
    expect(STAGE_COUNT_CAP).toBe(2.5)
    expect(STAGE_HP_GROWTH).toBe(1.0372)
    expect(STAGE_DAMAGE_GROWTH).toBe(1.06)
    expect(ENEMY_HP_MULTIPLIER).toBe(88 / 12)
    expect(STAGE_SPEED_GROWTH).toBe(0.005)
    expect(STAGE_SPEED_CAP).toBe(1.2)
    expect(HARD_MAX_BOSSES).toBe(5)
    expect(BOSS_WAVE_COMPANY_SHARE).toBe(0.5)
    expect(SPAWN_INTERVAL_FLOOR_MS).toBe(20)
  })
})

describe("effectiveWaveDefinition", () => {
  it("is the plain wave definition on normal", () => {
    for (const wave of [1, 2, 5, 9, 10, 15, 20, 29]) {
      expect(effectiveWaveDefinition(1, wave, "normal")).toEqual(buildWaveDefinition(1, wave))
    }
  })

  it.each<[number, number, number, number, number]>([
    // wave, normal quantity, normal interval, hard quantity, hard interval (ms)
    [1, 26, 775, 130, 310], // round(775 * 0.4) = 310
    [2, 32, 750, 160, 300],
    [5, 41, 675, 205, 270], // elite wave: round(50 * 0.8) + 1 = 41
  ])(
    "stage 1 wave %i: normal %i at %i ms becomes hard %i at %i ms",
    (wave, normalQuantity, normalInterval, hardQuantity, hardInterval) => {
      const normal = effectiveWaveDefinition(1, wave, "normal")
      const hard = effectiveWaveDefinition(1, wave, "hard")

      expect([normal.quantity, normal.spawnIntervalMs]).toEqual([normalQuantity, normalInterval])
      expect([hard.quantity, hard.spawnIntervalMs]).toEqual([hardQuantity, hardInterval])
    }
  )

  it("keeps everything but quantity, interval and boss count from the base definition on hard", () => {
    const hard = effectiveWaveDefinition(1, 15, "hard")
    const normal = buildWaveDefinition(1, 15)

    expect(hard.wave).toBe(normal.wave)
    expect(hard.composition).toEqual(normal.composition)
    expect(hard.isEliteWave).toBe(normal.isEliteWave)
    expect(hard.isBossWave).toBe(normal.isBossWave)
  })

  it("raises a hard interval below 60 ms to 60 ms on stage 1", () => {
    // wave 29 normal interval is 120 ms (clamped), 120 * 0.4 = 48
    expect(buildWaveDefinition(1, 29).spawnIntervalMs).toBe(120)
    expect(effectiveWaveDefinition(1, 29, "hard").spawnIntervalMs).toBe(60)
  })

  // feature 013: "gives a hard boss wave 5 bosses at a 60 ms interval" encoded a boss-only wave
  // (quantity 1 per boss, interval 0); a boss wave now has company and a spawn interval.
  it("gives a hard boss wave 5 bosses and 5 times the company", () => {
    const hard = effectiveWaveDefinition(1, 10, "hard")
    expect(hard.bossCount).toBe(5)
    expect(hard.quantity).toBe(Math.round(80 * 0.5) * 5)
    expect(hard.spawnIntervalMs).toBe(Math.round(550 * 0.4))
    expect(effectiveWaveDefinition(1, 10, "normal").bossCount).toBe(1)
  })

  it("does not change the base definition it is built from", () => {
    const before = buildWaveDefinition(3, 3)
    effectiveWaveDefinition(3, 3, "hard")
    expect(buildWaveDefinition(3, 3)).toEqual(before)
  })
})

describe("boss waves are the round waves within the stage", () => {
  const bossWavesOf = (stageNumber: number): number[] =>
    Array.from({ length: waveCountForStage(stageNumber) }, (_, index) => index + 1).filter(
      (wave) => buildWaveDefinition(stageNumber, wave).isBossWave
    )

  it.each<[number, number[]]>([
    [1, [10]],
    [11, [10]],
    [21, [10, 20]],
    [31, [10, 20]],
    [41, [10, 20, 30]],
  ])("stage %i has boss waves %j", (stageNumber, expected) => {
    expect(bossWavesOf(stageNumber)).toEqual(expected)
  })

  it("makes wave 15 of stage 11 a regular elite wave", () => {
    const wave = buildWaveDefinition(11, 15)
    expect(wave.isBossWave).toBe(false)
    expect(wave.bossCount).toBe(0)
    expect(wave.isEliteWave).toBe(true)
  })
})

describe("bossCount", () => {
  it.each<[number, number, number]>([
    [1, 10, 1],
    [20, 10, 1],
    [21, 10, 1],
    [21, 20, 2],
    [31, 20, 2],
    [40, 10, 1],
    [40, 20, 2],
    [40, 25, 0],
    [41, 10, 1],
    [41, 20, 1],
    [41, 30, 3],
    [41, 15, 0],
  ])("normal stage %i wave %i has %i boss(es)", (stageNumber, wave, expected) => {
    expect(buildWaveDefinition(stageNumber, wave).bossCount).toBe(expected)
    expect(effectiveWaveDefinition(stageNumber, wave, "normal").bossCount).toBe(expected)
  })

  it("is 5 on every boss wave on hard and never above the cap", () => {
    expect(effectiveWaveDefinition(1, 10, "hard").bossCount).toBe(5)
    expect(effectiveWaveDefinition(21, 20, "hard").bossCount).toBe(5)
    expect(effectiveWaveDefinition(41, 30, "hard").bossCount).toBe(5)
    expect(effectiveWaveDefinition(41, 15, "hard").bossCount).toBe(0)
    for (const stageNumber of STAGE_NUMBERS) {
      for (let wave = 1; wave <= waveCountForStage(stageNumber); wave++) {
        const definition = effectiveWaveDefinition(stageNumber, wave, "hard")
        expect(definition.bossCount).toBeLessThanOrEqual(HARD_MAX_BOSSES)
        expect(definition.bossCount > 0).toBe(definition.isBossWave)
      }
    }
  })
})

describe("boss-wave company", () => {
  it("is half the wave's regular quantity of the normal mix, with no boss and no elite", () => {
    const wave = buildWaveDefinition(1, 10)
    const countMult = stageCountMultiplier(1)

    expect(wave.quantity).toBe(Math.round((20 + 6 * 10) * countMult * 0.5))
    expect(wave.isEliteWave).toBe(false)
    expect(wave.composition).toEqual(compositionForWave(1, 10))
    expect(wave.composition.map((entry) => entry.archetype)).not.toContain("boss")
    expect(wave.composition.map((entry) => entry.archetype)).not.toContain("elite")
  })

  it("scales with the stage count multiplier", () => {
    const wave = buildWaveDefinition(21, 20)
    expect(wave.quantity).toBe(Math.round((20 + 6 * 20) * stageCountMultiplier(21) * 0.5))
  })

  it("keeps elite waves as today", () => {
    const wave = buildWaveDefinition(1, 5)
    expect(wave.quantity).toBe(Math.round((20 + 6 * 5) * 0.8) + 1)
    expect(wave.isEliteWave).toBe(true)
    expect(wave.composition.find((entry) => entry.archetype === "elite")?.weight).toBe(20)
    const stage20 = buildWaveDefinition(20, 15)
    expect(stage20.quantity).toBe(Math.round((20 + 6 * 15) * stageCountMultiplier(20) * 0.8) + 1)
  })

  it("never has a boss in any composition", () => {
    for (const stageNumber of STAGE_NUMBERS) {
      for (let wave = 1; wave <= waveCountForStage(stageNumber); wave++) {
        const archetypes = buildWaveDefinition(stageNumber, wave).composition.map(
          (entry) => entry.archetype
        )
        expect(archetypes).not.toContain("boss")
      }
    }
  })

  it("multiplies regular and boss-wave quantities by 5 on hard", () => {
    for (const [stageNumber, wave] of [
      [1, 3],
      [1, 10],
      [21, 20],
      [41, 30],
    ]) {
      const normal = effectiveWaveDefinition(stageNumber, wave, "normal")
      const hard = effectiveWaveDefinition(stageNumber, wave, "hard")
      expect(hard.quantity).toBe(normal.quantity * 5)
    }
  })
})

describe("stage count multiplier", () => {
  it("is 1 on stage 1, +4% per stage and capped at 2.5", () => {
    expect(stageCountMultiplier(1)).toBe(1)
    expect(stageCountMultiplier(2)).toBeCloseTo(1.04, 10)
    expect(stageCountMultiplier(38)).toBeCloseTo(2.48, 10)
    expect(stageCountMultiplier(39)).toBe(2.5)
    expect(stageCountMultiplier(50)).toBe(2.5)
  })

  it("never lowers the regular quantity of the same wave on the next stage", () => {
    for (let stageNumber = 1; stageNumber < STAGE_COUNT; stageNumber++) {
      for (const wave of [1, 3, 7, 10]) {
        const quantity = (n: number): number => buildWaveDefinition(n, wave).quantity
        expect(quantity(stageNumber + 1)).toBeGreaterThanOrEqual(quantity(stageNumber))
      }
    }
  })
})

describe("scaleEnemyStats", () => {
  it("matches the old per-wave curve on stage 1", () => {
    expect(scaleEnemyStats("grunt", 1, 1)).toEqual({
      hp: 88,
      damage: 6,
      moveSpeed: 70,
      xpValue: 1,
      goldValue: 1,
    })
    expect(scaleEnemyStats("grunt", 10, 1)).toEqual({
      hp: Math.round(88 * Math.pow(1.15, 9)),
      damage: Math.round(6 * Math.pow(1.15, 9)),
      moveSpeed: Math.round(70 * Math.pow(1.05, 9)),
      xpValue: 1,
      goldValue: 1,
    })
  })

  it("has the base HP of feature 014 (x 88 / 12, rounded per archetype)", () => {
    const baseHp = Object.fromEntries(
      (["grunt", "runner", "brute", "caster", "elite", "boss"] as const).map((archetype) => [
        archetype,
        ENEMY_ARCHETYPE_STATS[archetype].hp,
      ])
    )
    expect(baseHp).toEqual({
      grunt: 88,
      runner: 59,
      brute: 293,
      caster: 147,
      elite: 880,
      boss: 8800,
    })
  })

  it("raises HP by 1.0372 per stage (stage 20 = 2x stage 1) and damage by 1.06 (feature 014, FR-013)", () => {
    expect(stageHpScale(1)).toBe(1)
    expect(stageDamageScale(1)).toBe(1)
    expect(stageHpScale(20) / stageHpScale(1)).toBeCloseTo(2.0, 2)
    for (let stageNumber = 1; stageNumber < STAGE_COUNT; stageNumber++) {
      expect(stageHpScale(stageNumber + 1) / stageHpScale(stageNumber)).toBeCloseTo(1.0372, 10)
      expect(stageDamageScale(stageNumber + 1) / stageDamageScale(stageNumber)).toBeCloseTo(
        1.06,
        10
      )
      for (const archetype of ["grunt", "runner", "brute", "caster", "elite", "boss"] as const) {
        const current = scaleEnemyStats(archetype, 5, stageNumber)
        const next = scaleEnemyStats(archetype, 5, stageNumber + 1)
        // After Math.round small values (runner damage 4) do not rise every stage.
        expect(next.hp).toBeGreaterThanOrEqual(current.hp)
        expect(next.damage).toBeGreaterThanOrEqual(current.damage)
      }
    }
  })

  it("raises speed by 0.5% per stage up to x1.2 at stage 41", () => {
    expect(scaleEnemyStats("runner", 1, 21).moveSpeed).toBe(Math.round(130 * 1.1))
    expect(scaleEnemyStats("runner", 1, 41).moveSpeed).toBe(Math.round(130 * 1.2))
    expect(scaleEnemyStats("runner", 1, 50).moveSpeed).toBe(Math.round(130 * 1.2))
  })

  it("applies the same rule to bosses and leaves xp and gold unchanged", () => {
    const boss = scaleEnemyStats("boss", 10, 30)
    expect(boss.hp).toBe(Math.round(8800 * Math.pow(1.15, 9) * Math.pow(1.0372, 29)))
    expect(boss.damage).toBe(Math.round(35 * Math.pow(1.15, 9) * Math.pow(1.06, 29)))
    expect(boss.xpValue).toBe(25)
    expect(boss.goldValue).toBe(200)
  })
})

describe("ENEMY_START_STAGE", () => {
  it("has grunt, runner, brute and caster at stage 1", () => {
    expect(ENEMY_START_STAGE).toEqual({ grunt: 1, runner: 1, brute: 1, caster: 1 })
  })

  it("leaves out a type before its start stage (test-only table)", () => {
    const table = { ...ENEMY_START_STAGE, caster: 3 }
    const archetypesOn = (stageNumber: number): string[] =>
      compositionForWave(stageNumber, 14, table).map((entry) => entry.archetype)

    expect(archetypesOn(2)).not.toContain("caster")
    expect(archetypesOn(3)).toContain("caster")
    expect(compositionForWave(1, 14).map((entry) => entry.archetype)).toContain("caster")
  })
})

// FR-006 / research R2: the time a wave takes to spawn stays about the same on every stage.
describe("spawn interval", () => {
  const referenceDefinition = (wave: number, difficulty: Difficulty): WaveDefinition => {
    // Count multiplier 1: today's formulas, valid for any wave number.
    const base = 20 + 6 * wave
    const isBoss = wave % 10 === 0
    const isElite = wave % 5 === 0 && !isBoss
    const normalQuantity = isBoss
      ? Math.round(base * 0.5)
      : isElite
        ? Math.round(base * 0.8) + 1
        : base
    const normalInterval = Math.max(120, 800 - 25 * wave)
    return {
      wave,
      quantity: difficulty === "hard" ? normalQuantity * 5 : normalQuantity,
      spawnIntervalMs:
        difficulty === "hard" ? Math.max(60, Math.round(normalInterval * 0.4)) : normalInterval,
      composition: [],
      isEliteWave: isElite,
      isBossWave: isBoss,
      bossCount: 0,
    }
  }
  const spawnTime = (definition: WaveDefinition): number =>
    Math.ceil(definition.quantity / MAX_BATCH) * definition.spawnIntervalMs

  it("equals today's on stage 1 for both difficulties", () => {
    for (let wave = 1; wave <= 10; wave++) {
      const normalInterval = Math.max(120, 800 - 25 * wave)
      expect(effectiveWaveDefinition(1, wave, "normal").spawnIntervalMs).toBe(normalInterval)
      expect(effectiveWaveDefinition(1, wave, "hard").spawnIntervalMs).toBe(
        Math.max(60, Math.round(0.4 * normalInterval))
      )
    }
  })

  // A retune of STAGE_COUNT_GROWTH that fails this should re-examine the tolerance, not the code:
  // the ceil of small batch counts moves low waves by up to about 14.5%.
  it("keeps the spawn time of every wave within 15% of stage 1's, and the floor never binds", () => {
    let smallestInterval = Infinity
    for (const stageNumber of STAGE_NUMBERS) {
      for (let wave = 1; wave <= waveCountForStage(stageNumber); wave++) {
        for (const difficulty of ["normal", "hard"] as const) {
          const definition = effectiveWaveDefinition(stageNumber, wave, difficulty)
          const reference = referenceDefinition(wave, difficulty)
          const ratio = spawnTime(definition) / spawnTime(reference)
          expect(
            Math.abs(ratio - 1),
            `stage ${stageNumber} wave ${wave} ${difficulty}`
          ).toBeLessThan(0.15)
          expect(definition.spawnIntervalMs).toBeGreaterThanOrEqual(SPAWN_INTERVAL_FLOOR_MS)
          smallestInterval = Math.min(smallestInterval, definition.spawnIntervalMs)
        }
      }
    }
    expect(smallestInterval).toBeGreaterThanOrEqual(24)
  })
})

describe("spawnBatchSize", () => {
  it("is the smallest of the batch cap, the enemies left and the free slots", () => {
    expect(spawnBatchSize({ spawned: 0, total: 100, freeSlots: 500 })).toBe(MAX_BATCH)
    expect(spawnBatchSize({ spawned: 98, total: 100, freeSlots: 500 })).toBe(2)
    expect(spawnBatchSize({ spawned: 0, total: 100, freeSlots: 3 })).toBe(3)
  })

  it("is 0 when the pool is full or the wave is spawned", () => {
    expect(spawnBatchSize({ spawned: 10, total: 100, freeSlots: 0 })).toBe(0)
    expect(spawnBatchSize({ spawned: 100, total: 100, freeSlots: 50 })).toBe(0)
    expect(spawnBatchSize({ spawned: 101, total: 100, freeSlots: 50 })).toBe(0)
  })
})
