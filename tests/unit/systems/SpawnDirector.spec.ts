import { describe, it, expect, vi } from "vitest"
import { SpawnDirector } from "@/game/systems/SpawnDirector"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import { buildWaveDefinition, scaleEnemyStats } from "@/data/waves.config"
import type * as Phaser from "phaser"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { BossDirector } from "@/game/systems/BossDirector"
import type { Player } from "@/game/entities/Player"
import type { SpawnDirectorOptions } from "@/game/systems/SpawnDirector"
import { makeTestRng } from "../../helpers/runRandomFixture"

// ─── Wave timing constants (derived from waves.config formula) ────────────────
// Wave 1: quantity = 20 + 1*6 = 26, spawnIntervalMs = max(120, 800-25) = 775ms
// Hard ×5 quantity, ×0.4 interval  → 130 enemies, max(60, 310) = 310ms
const BREAK_DURATION_MS = 3_000

// ─── Stub factories ───────────────────────────────────────────────────────────

/** An enemy shape compatible with what SpawnDirector.spawnOne() assigns. */
const createSpawnEnemyShape = () => ({
  spawn: vi.fn(),
  isElite: false,
  sprite: {
    setTint: vi.fn(),
    setScale: vi.fn(),
    scaleX: 1,
  },
})

/**
 * Enemy pool stub for SpawnDirector.
 * `countAliveValue` is a ref so tests can change it after construction.
 */
const STUB_POOL_CAPACITY = 500

const createSpawnEnemyPool = (
  countAliveValue = { current: 0 },
  capacity = STUB_POOL_CAPACITY
) => {
  // feature 013: like the real pool, it hands out nothing when full and reports its free slots.
  const pool = {
    countAlive: vi.fn(() => countAliveValue.current),
    freeSlots: vi.fn(() => Math.max(0, capacity - countAliveValue.current)),
    acquire: vi.fn(() => (countAliveValue.current >= capacity ? null : createSpawnEnemyShape())),
    release: vi.fn(),
    releaseAll: vi.fn(),
  }
  return pool
}

const createSpawnPlayerStub = () => ({
  container: { x: 0, y: 0 },
})

const makeSceneWithWorldView = () => {
  const base = createSceneStub()
  return base // SceneStub now includes worldView on cameras.main
}

interface MakeSpawnDirectorOpts extends Partial<SpawnDirectorOptions> {
  countAliveRef?: { current: number }
  bossCountRef?: { current: number }
  poolCapacity?: number
}

const makeSpawnDirector = (opts: MakeSpawnDirectorOpts = {}) => {
  const scene = makeSceneWithWorldView()
  const countAliveRef = opts.countAliveRef ?? { current: 0 }
  const enemyPool = createSpawnEnemyPool(countAliveRef, opts.poolCapacity)
  const player = createSpawnPlayerStub()
  const onVictory = opts.onVictory ?? vi.fn()
  const bossCountRef = opts.bossCountRef
  const spawnBoss = vi.fn()
  const bossDir = bossCountRef
    ? { setWave: vi.fn(), countAlive: vi.fn(() => bossCountRef.current), spawnBoss }
    : undefined

  const director = new SpawnDirector(
    scene as unknown as Phaser.Scene,
    enemyPool as unknown as EnemyPool,
    player as unknown as Player,
    {
      worldMin: -1000,
      worldMax: 1000,
      random: makeTestRng("spawn"),
      difficulty: opts.difficulty ?? "normal",
      stageNumber: opts.stageNumber ?? 1,
      maxWave: opts.maxWave,
      onVictory,
      bossDir: bossDir as unknown as BossDirector | undefined,
      initialWave: opts.initialWave,
      restoreMode: opts.restoreMode ?? false,
      spawnedThisWave: opts.spawnedThisWave,
    }
  )

  return { director, scene, enemyPool, player, onVictory, countAliveRef, spawnBoss }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("SpawnDirector — construction", () => {
  it("starts at wave 1 by default and emits run:wave-changed", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")

    const { director } = makeSpawnDirector()

    expect(director.currentWave).toBe(1)
    expect(waveChangedSpy).toHaveBeenCalledWith(
      expect.objectContaining({ wave: 1 })
    )
  })

  it("restoreMode skips fresh spawning and starts at the given initialWave", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")

    const { director } = makeSpawnDirector({
      initialWave: 4,
      restoreMode: true,
    })

    expect(director.currentWave).toBe(4)
    expect(waveChangedSpy).toHaveBeenCalledWith(
      expect.objectContaining({ wave: 4 })
    )
  })

  it("restoreMode on a boss wave emits isBossWave true", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")

    makeSpawnDirector({ initialWave: 10, restoreMode: true })

    expect(waveChangedSpy).toHaveBeenCalledWith({ wave: 10, isBossWave: true })
  })

  it("restoreMode on a normal wave emits isBossWave false", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")

    makeSpawnDirector({ initialWave: 9, restoreMode: true })

    expect(waveChangedSpy).toHaveBeenCalledWith({ wave: 9, isBossWave: false })
  })

  it("restoreMode=false begins fresh spawning (acquire called after spawnIntervalMs)", () => {
    const wave1Def = buildWaveDefinition(1, 1)
    const { director, enemyPool } = makeSpawnDirector({ restoreMode: false })

    director.update(wave1Def.spawnIntervalMs)

    expect(enemyPool.acquire).toHaveBeenCalled()
  })
})

describe("SpawnDirector — restored boss", () => {
  it("keeps the wave open until the restored boss is dead", () => {
    const waveBreakSpy = spyOnBridge("run:wave-break")
    const bossCountRef = { current: 1 }
    const { director } = makeSpawnDirector({ initialWave: 10, restoreMode: true, bossCountRef })

    director.update(16)
    expect(waveBreakSpy).not.toHaveBeenCalled()

    bossCountRef.current = 0
    director.update(16)
    expect(waveBreakSpy).toHaveBeenCalledWith({ wave: 10 })
  })
})

describe("SpawnDirector — phase transitions", () => {
  it("transitions waiting → break when all enemies die", () => {
    const waveBreakSpy = spyOnBridge("run:wave-break")
    const countAliveRef = { current: 5 }
    const { director } = makeSpawnDirector({ initialWave: 1, restoreMode: true, countAliveRef })

    // Enemies still alive — should NOT transition
    director.update(1)
    expect(waveBreakSpy).not.toHaveBeenCalled()

    // All enemies dead
    countAliveRef.current = 0
    director.update(1)
    expect(waveBreakSpy).toHaveBeenCalledWith({ wave: 1 })
  })

  it("transitions break → next wave after BREAK_DURATION_MS", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")
    const { director } = makeSpawnDirector({ initialWave: 1, restoreMode: true })

    // Trigger break phase (countAlive defaults to 0)
    director.update(1) // waiting → break
    waveChangedSpy.mockClear() // ignore the wave 1 change from construction

    director.update(BREAK_DURATION_MS)

    expect(director.currentWave).toBe(2)
    expect(waveChangedSpy).toHaveBeenCalledWith(
      expect.objectContaining({ wave: 2 })
    )
  })

  it("does NOT transition break → next wave before BREAK_DURATION_MS", () => {
    const { director } = makeSpawnDirector({ initialWave: 1, restoreMode: true })

    director.update(1) // waiting → break
    director.update(BREAK_DURATION_MS - 100) // still inside break

    expect(director.currentWave).toBe(1)
  })

  it("stop() halts update processing — update() becomes a no-op", () => {
    const { director, enemyPool } = makeSpawnDirector({ restoreMode: false })

    director.stop()
    const callsBefore = (enemyPool.acquire as ReturnType<typeof vi.fn>).mock.calls.length
    director.update(10_000) // should not spawn anything

    expect((enemyPool.acquire as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore)
  })

  it("stop() is idempotent — calling twice does not throw", () => {
    const { director } = makeSpawnDirector()

    director.stop()
    expect(() => director.stop()).not.toThrow()
  })
})

describe("SpawnDirector — victory", () => {
  it("fires onVictory once when final wave is cleared", () => {
    const onVictory = vi.fn()
    const { director } = makeSpawnDirector({
      initialWave: 3,
      restoreMode: true,
      maxWave: 3,
      onVictory,
    })

    // Wave 3, all enemies dead → break
    director.update(1)
    // Break finishes → would start wave 4, but maxWave = 3 → victory
    director.update(BREAK_DURATION_MS)

    expect(onVictory).toHaveBeenCalledTimes(1)
  })

  it("fires onVictory only once even if update is called repeatedly", () => {
    const onVictory = vi.fn()
    const { director } = makeSpawnDirector({
      initialWave: 2,
      restoreMode: true,
      maxWave: 2,
      onVictory,
    })

    director.update(1)
    director.update(BREAK_DURATION_MS)
    director.update(10_000) // extra calls after victory

    expect(onVictory).toHaveBeenCalledTimes(1)
  })

  it("does not fire onVictory if maxWave is not set", () => {
    const onVictory = vi.fn()
    const { director } = makeSpawnDirector({
      initialWave: 1,
      restoreMode: true,
      // maxWave omitted
      onVictory,
    })

    director.update(1)
    director.update(BREAK_DURATION_MS + 1)

    expect(onVictory).not.toHaveBeenCalled()
  })
})

describe("SpawnDirector — difficulty scaling", () => {
  it("hard difficulty spawns enemies faster than normal (shorter spawnIntervalMs)", () => {
    // Wave 1 normal spawnIntervalMs = 775ms.
    // Wave 1 hard  spawnIntervalMs = max(60, round(775 * 0.4)) = 310ms.
    // At 400ms: normal hasn't fired yet; hard has.
    const normalPool = createSpawnEnemyPool()
    const hardPool = createSpawnEnemyPool()

    const makeScene = () => makeSceneWithWorldView() as unknown as Phaser.Scene
    const player = createSpawnPlayerStub() as unknown as Player

    const normalDir = new SpawnDirector(makeScene(), normalPool as unknown as EnemyPool, player, {
      worldMin: -1000, worldMax: 1000, random: makeTestRng("spawn"), difficulty: "normal", stageNumber: 1,
    })
    const hardDir = new SpawnDirector(makeScene(), hardPool as unknown as EnemyPool, player, {
      worldMin: -1000, worldMax: 1000, random: makeTestRng("spawn"), difficulty: "hard", stageNumber: 1,
    })

    normalDir.update(400)
    hardDir.update(400)

    // Normal: 400ms < 775ms → no spawn
    expect((normalPool.acquire as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0)
    // Hard: 400ms > 310ms → at least one spawn batch
    expect((hardPool.acquire as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0)
  })

  it("hard difficulty uses 5× the wave quantity (more total enemy acquisitions)", () => {
    // Wave 1 normal: 26 enemies.  Hard: 130 enemies.
    // SpawnDirector processes ONE batch per update() call, so we simulate many
    // small ticks to drive both directors through their full spawning phase.
    const normalPool = createSpawnEnemyPool()
    const hardPool = createSpawnEnemyPool()
    const makeScene = () => makeSceneWithWorldView() as unknown as Phaser.Scene
    const player = createSpawnPlayerStub() as unknown as Player

    const normalDir = new SpawnDirector(makeScene(), normalPool as unknown as EnemyPool, player, {
      worldMin: -1000, worldMax: 1000, random: makeTestRng("spawn"), difficulty: "normal", stageNumber: 1,
    })
    const hardDir = new SpawnDirector(makeScene(), hardPool as unknown as EnemyPool, player, {
      worldMin: -1000, worldMax: 1000, random: makeTestRng("spawn"), difficulty: "hard", stageNumber: 1,
    })

    // Tick in 100ms steps for 30 seconds — long enough to exhaust both waves
    for (let t = 0; t < 30_000; t += 100) {
      normalDir.update(100)
      hardDir.update(100)
    }

    const normalCount = (normalPool.acquire as ReturnType<typeof vi.fn>).mock.calls.length
    const hardCount = (hardPool.acquire as ReturnType<typeof vi.fn>).mock.calls.length

    // Wave 1 normal = 26, hard = 130 — hard must have acquired at least 3× more
    expect(hardCount).toBeGreaterThan(normalCount * 2)
  })
})

// Balance lock (feature 007 T008, SC-006): the batch size, the hard-mode multipliers and the
// minimum hard interval, written against the constants as they were inside SpawnDirector. They run
// unchanged after the constants moved to src/data/waves.config.ts.
describe("SpawnDirector — spawn rules (lock)", () => {
  const countAcquires = (pool: ReturnType<typeof createSpawnEnemyPool>): number =>
    (pool.acquire as ReturnType<typeof vi.fn>).mock.calls.length

  const createDirector = (difficulty: "normal" | "hard", initialWave: number) => {
    // One enemy stays alive, so the wave never ends and the next one never begins.
    const enemyPool = createSpawnEnemyPool({ current: 1 })
    const spawnBoss = vi.fn()
    const bossDir = { setWave: vi.fn(), countAlive: vi.fn(() => 0), spawnBoss }
    const director = new SpawnDirector(
      makeSceneWithWorldView() as unknown as Phaser.Scene,
      enemyPool as unknown as EnemyPool,
      createSpawnPlayerStub() as unknown as Player,
      {
        worldMin: -1000,
        worldMax: 1000,
        random: makeTestRng("spawn"),
        difficulty,
        stageNumber: 1,
        initialWave,
        bossDir: bossDir as unknown as BossDirector,
      }
    )
    return { director, enemyPool, spawnBoss }
  }

  it("spawns at most 5 enemies per tick", () => {
    const { director, enemyPool } = createDirector("normal", 1)

    director.update(775) // wave 1 interval

    expect(countAcquires(enemyPool)).toBe(5)
  })

  it("spawns the last batch of a wave with only the remaining enemies", () => {
    const { director, enemyPool } = createDirector("normal", 1)

    for (let tick = 0; tick < 6; tick++) director.update(775) // 26 enemies = 5 batches of 5 + 1

    expect(countAcquires(enemyPool)).toBe(26)
  })

  it("hard wave 1: first batch at 310 ms, not at 309 ms", () => {
    const early = createDirector("hard", 1)
    const onTime = createDirector("hard", 1)

    early.director.update(309)
    onTime.director.update(310)

    expect(countAcquires(early.enemyPool)).toBe(0)
    expect(countAcquires(onTime.enemyPool)).toBe(5)
  })

  it("hard wave 1 spawns exactly 130 enemies (5 x 26)", () => {
    const { director, enemyPool } = createDirector("hard", 1)

    for (let tick = 0; tick < 100; tick++) director.update(310)

    expect(countAcquires(enemyPool)).toBe(130)
  })

  it("hard never goes below a 60 ms interval", () => {
    // wave 29: normal interval is clamped to 120 ms; 120 * 0.4 = 48, raised to 60
    const early = createDirector("hard", 29)
    const onTime = createDirector("hard", 29)

    early.director.update(59)
    onTime.director.update(60)

    expect(countAcquires(early.enemyPool)).toBe(0)
    expect(countAcquires(onTime.enemyPool)).toBe(5)
  })

  // feature 013: a boss wave spawns its bosses in beginWave itself (no interval), then its company.
  it("hard boss wave spawns 5 bosses at once, before any interval passes", () => {
    const { spawnBoss } = createDirector("hard", 10)

    expect(spawnBoss).toHaveBeenCalledTimes(5)
  })

  it("normal boss wave spawns 1 boss at once", () => {
    const { spawnBoss } = createDirector("normal", 10)

    expect(spawnBoss).toHaveBeenCalledTimes(1)
  })
})

describe("SpawnDirector — boss waves with company (feature 013)", () => {
  it("spawns 1 boss on stage 1 wave 10 in the constructor, then round(80 * 0.5) = 40 enemies by interval", () => {
    const { director, enemyPool, spawnBoss } = makeSpawnDirector({
      initialWave: 10,
      bossCountRef: { current: 1 },
      countAliveRef: { current: 0 },
    })

    expect(spawnBoss).toHaveBeenCalledTimes(1)
    expect(enemyPool.acquire).not.toHaveBeenCalled()

    // 550 ms interval (800 - 250), 40 enemies = 8 batches of 5
    for (let batch = 0; batch < 8; batch++) director.update(550)
    expect(enemyPool.acquire).toHaveBeenCalledTimes(40)
    director.update(550)
    expect(enemyPool.acquire).toHaveBeenCalledTimes(40)
    expect(spawnBoss).toHaveBeenCalledTimes(1)
  })

  it.each<[string, number, number, "normal" | "hard", number]>([
    ["stage 21 wave 20", 21, 20, "normal", 2],
    ["stage 41 wave 30", 41, 30, "normal", 3],
    ["stage 1 wave 10 on hard", 1, 10, "hard", 5],
    ["stage 21 wave 10", 21, 10, "normal", 1],
  ])("%s spawns %i boss(es) through BossDirector.spawnBoss", (_label, stageNumber, wave, difficulty, bosses) => {
    const { spawnBoss } = makeSpawnDirector({
      stageNumber,
      initialWave: wave,
      difficulty,
      maxWave: wave,
      bossCountRef: { current: 0 },
    })

    expect(spawnBoss).toHaveBeenCalledTimes(bosses)
  })

  it("goes to break only when the enemies and the bosses are all dead", () => {
    const waveBreakSpy = spyOnBridge("run:wave-break")
    const bossCountRef = { current: 1 }
    const countAliveRef = { current: 0 }
    const { director } = makeSpawnDirector({ initialWave: 10, bossCountRef, countAliveRef })

    for (let tick = 0; tick < 12; tick++) director.update(550) // every enemy spawned
    expect(waveBreakSpy).not.toHaveBeenCalled()

    countAliveRef.current = 3
    bossCountRef.current = 0
    director.update(16)
    expect(waveBreakSpy).not.toHaveBeenCalled() // enemies still alive

    countAliveRef.current = 0
    bossCountRef.current = 1
    director.update(16)
    expect(waveBreakSpy).not.toHaveBeenCalled() // the boss is still alive

    bossCountRef.current = 0
    director.update(16)
    expect(waveBreakSpy).toHaveBeenCalledWith({ wave: 10 })
  })

  it("makes wave 15 of stage 11 a regular wave (isBossWave false)", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")

    makeSpawnDirector({ stageNumber: 11, initialWave: 15 })

    expect(waveChangedSpy).toHaveBeenCalledWith({ wave: 15, isBossWave: false })
  })

  it("restoreMode on wave 10 of stage 11 still emits isBossWave true", () => {
    const waveChangedSpy = spyOnBridge("run:wave-changed")

    makeSpawnDirector({ stageNumber: 11, initialWave: 10, restoreMode: true })

    expect(waveChangedSpy).toHaveBeenCalledWith({ wave: 10, isBossWave: true })
  })

  it("scales a regular enemy with the stage (stage 2 grunt HP above stage 1's at the same wave)", () => {
    const spawnedHp = (stageNumber: number): number => {
      const { director, enemyPool } = makeSpawnDirector({ stageNumber, initialWave: 8 })
      director.update(10_000)
      const enemy = enemyPool.acquire.mock.results[0].value as ReturnType<typeof createSpawnEnemyShape>
      return (enemy.spawn.mock.calls[0][0] as { hp: number; archetypeId: string }).hp
    }
    // Any archetype of wave 8; grunt HP is 12 * 1.15^7 = 32 on stage 1.
    const stage1 = spawnedHp(1)
    const stage2 = spawnedHp(2)
    const stage30 = spawnedHp(30)

    expect(stage2).toBeGreaterThanOrEqual(stage1)
    expect(stage30).toBeGreaterThan(stage1)
    expect(scaleEnemyStats("grunt", 8, 2).hp).toBeGreaterThan(scaleEnemyStats("grunt", 8, 1).hp)
  })
})

describe("SpawnDirector — resume keeps unspawned enemies (feature 013)", () => {
  it("exposes how many enemies of the wave have spawned", () => {
    const { director } = makeSpawnDirector({ initialWave: 1 })

    expect(director.spawnedInWave).toBe(0)
    director.update(775)
    expect(director.spawnedInWave).toBe(5)
  })

  it("continues spawning the rest of the wave from a snapshot's spawnedThisWave", () => {
    // wave 3 on stage 1: 20 + 18 = 38 enemies; 30 had spawned when the snapshot was taken
    const total = buildWaveDefinition(1, 3).quantity
    const { director, enemyPool } = makeSpawnDirector({
      initialWave: 3,
      restoreMode: true,
      spawnedThisWave: 30,
      countAliveRef: { current: 12 },
    })

    for (let tick = 0; tick < 20; tick++) director.update(700)

    expect(enemyPool.acquire).toHaveBeenCalledTimes(total - 30)
    expect(director.spawnedInWave).toBe(total)
  })

  it("restores a boss wave started just before the snapshot with its boss alive and not spawning another", () => {
    const waveBreakSpy = spyOnBridge("run:wave-break")
    const bossCountRef = { current: 1 } // restored by RunScene from the snapshot
    const countAliveRef = { current: 0 }
    const { director, enemyPool, spawnBoss } = makeSpawnDirector({
      initialWave: 10,
      restoreMode: true,
      spawnedThisWave: 0,
      bossCountRef,
      countAliveRef,
    })

    expect(spawnBoss).not.toHaveBeenCalled()
    director.update(16)
    expect(waveBreakSpy).not.toHaveBeenCalled() // not a boss wave in "waiting" with the boss gone

    for (let tick = 0; tick < 8; tick++) director.update(550)
    expect(enemyPool.acquire).toHaveBeenCalledTimes(40)
    bossCountRef.current = 0
    director.update(16)
    expect(waveBreakSpy).toHaveBeenCalledWith({ wave: 10 })
  })

  it("resumes a snapshot without the field as today: waiting, nothing more spawns", () => {
    const { director, enemyPool } = makeSpawnDirector({ initialWave: 3, restoreMode: true })

    director.update(10_000)

    expect(enemyPool.acquire).not.toHaveBeenCalled()
  })
})

describe("SpawnDirector — no enemy is thrown away (FR-006)", () => {
  // feature 013: "no enemy is ever thrown away"; before, a full pool lost the enemy and the caller
  // still counted the spawn.
  it("never has more alive than the pool holds and spawns every enemy of the wave in the end", () => {
    const waveBreakSpy = spyOnBridge("run:wave-break")
    const total = buildWaveDefinition(1, 1).quantity // 26
    const countAliveRef = { current: 0 }
    const { director, enemyPool } = makeSpawnDirector({ poolCapacity: 10, countAliveRef })
    const spawnedNow = (): number => enemyPool.acquire.mock.results.filter((r) => r.value).length
    let maxAlive = 0
    let killedTotal = 0

    for (let frame = 0; frame < 400 && killedTotal < total; frame++) {
      const before = spawnedNow()
      director.update(775)
      countAliveRef.current += spawnedNow() - before
      maxAlive = Math.max(maxAlive, countAliveRef.current)
      expect(countAliveRef.current).toBeLessThanOrEqual(10)
      // Spawning stays on while enemies are left, whatever the pool does
      if (spawnedNow() < total) expect(waveBreakSpy).not.toHaveBeenCalled()
      // Kill everything as it comes
      killedTotal += countAliveRef.current
      countAliveRef.current = 0
    }

    expect(spawnedNow()).toBe(total)
    expect(killedTotal).toBe(total)
    expect(maxAlive).toBeLessThanOrEqual(10)
    director.update(16)
    expect(waveBreakSpy).toHaveBeenCalledTimes(1)
  })

  it("spawns nothing and counts nothing while the pool is full", () => {
    const { director, enemyPool } = makeSpawnDirector({
      poolCapacity: 10,
      countAliveRef: { current: 10 },
    })

    director.update(10_000)
    director.update(10_000)

    expect(director.spawnedInWave).toBe(0)
    expect(enemyPool.acquire).not.toHaveBeenCalled()
  })

  it("spawns bosses even when the enemy pool is full", () => {
    const { spawnBoss } = makeSpawnDirector({
      initialWave: 10,
      poolCapacity: 10,
      countAliveRef: { current: 10 },
      bossCountRef: { current: 0 },
    })

    expect(spawnBoss).toHaveBeenCalledTimes(1)
  })

  it("does not stretch short intervals to whole frames (10 frames of 16 ms at 24 ms: 6 batches)", () => {
    // hard wave 29 on stage 50 is far beyond the sample; use hard wave 2 on stage 50: 800-50=750,
    // hard 300, / 2.5 = 120 ms. A 24 ms interval needs hard wave 29+ on stage 50: 120*0.4 = 48 -> 60
    // -> 24 ms. 150 waves of enemies keep it going.
    const { director, enemyPool } = makeSpawnDirector({
      stageNumber: 50,
      initialWave: 29,
      difficulty: "hard",
      countAliveRef: { current: 0 },
    })

    for (let frame = 0; frame < 10; frame++) director.update(16)

    expect(enemyPool.acquire).toHaveBeenCalledTimes(6 * 5)
  })
})
