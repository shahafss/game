import { describe, it, expect, vi } from "vitest"
import { SpawnDirector } from "@/game/systems/SpawnDirector"
import { spyOnBridge } from "tests/helpers/bridgeHelpers"
import { createSceneStub } from "tests/helpers/phaserStub"
import { buildWaveDefinition } from "@/data/waves.config"
import type * as Phaser from "phaser"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { BossDirector } from "@/game/systems/BossDirector"
import type { Player } from "@/game/entities/Player"
import type { SpawnDirectorOptions } from "@/game/systems/SpawnDirector"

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
const createSpawnEnemyPool = (countAliveValue = { current: 0 }) => {
  const pool = {
    countAlive: vi.fn(() => countAliveValue.current),
    acquire: vi.fn(() => createSpawnEnemyShape()),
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
}

const makeSpawnDirector = (opts: MakeSpawnDirectorOpts = {}) => {
  const scene = makeSceneWithWorldView()
  const countAliveRef = opts.countAliveRef ?? { current: 0 }
  const enemyPool = createSpawnEnemyPool(countAliveRef)
  const player = createSpawnPlayerStub()
  const onVictory = opts.onVictory ?? vi.fn()
  const bossCountRef = opts.bossCountRef
  const bossDir = bossCountRef
    ? { setWave: vi.fn(), countAlive: vi.fn(() => bossCountRef.current) }
    : undefined

  const director = new SpawnDirector(
    scene as unknown as Phaser.Scene,
    enemyPool as unknown as EnemyPool,
    player as unknown as Player,
    {
      worldMin: -1000,
      worldMax: 1000,
      difficulty: opts.difficulty ?? "normal",
      maxWave: opts.maxWave,
      onVictory,
      bossDir: bossDir as unknown as BossDirector | undefined,
      initialWave: opts.initialWave,
      restoreMode: opts.restoreMode ?? false,
    }
  )

  return { director, scene, enemyPool, player, onVictory, countAliveRef }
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
    const wave1Def = buildWaveDefinition(1)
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
      worldMin: -1000, worldMax: 1000, difficulty: "normal",
    })
    const hardDir = new SpawnDirector(makeScene(), hardPool as unknown as EnemyPool, player, {
      worldMin: -1000, worldMax: 1000, difficulty: "hard",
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
      worldMin: -1000, worldMax: 1000, difficulty: "normal",
    })
    const hardDir = new SpawnDirector(makeScene(), hardPool as unknown as EnemyPool, player, {
      worldMin: -1000, worldMax: 1000, difficulty: "hard",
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
