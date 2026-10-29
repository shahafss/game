import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest"
import type * as Phaser from "phaser"
import type * as CrowdRules from "@/data/crowdSeparation.rules"
import type { EnemyPool as EnemyPoolType } from "@/game/pools/EnemyPool"
import type { Enemy as EnemyType } from "@/game/entities/Enemy"
import { ARCHETYPE_MASS } from "@/data/crowd.config"
import { DevTimings } from "@/game/systems/DevTimings"

// Feature 015 T024 (research R10; FR-024..FR-027): the pool fills the crowd buffers from the alive
// enemies once per frame, runs computeSeparation once and hands each enemy its push.

vi.mock("@/data/crowdSeparation.rules", async (importOriginal) => {
  const original = await importOriginal<typeof CrowdRules>()
  return {
    ...original,
    createCrowdBuffers: vi.fn(original.createCrowdBuffers),
    // A recognisable push per buffer index: x = 100 + index, y = -(index + 1).
    computeSeparation: vi.fn((buffers: CrowdRules.CrowdBuffers, count: number) => {
      for (let index = 0; index < count; index++) {
        buffers.outX[index] = 100 + index
        buffers.outY[index] = -(index + 1)
        // Every second enemy (index 1, 3, ...) is blocked.
        buffers.hold[index] = index % 2
      }
      return 0
    }),
  }
})

// tests/setup.ts imports PhaserBridge -> RunScene -> EnemyPool, so the real modules are already
// cached when this file's mock is registered: reset the cache and load them fresh.
let EnemyPool: typeof EnemyPoolType
let Enemy: typeof EnemyType
let computeSeparation: typeof CrowdRules.computeSeparation
let createCrowdBuffers: typeof CrowdRules.createCrowdBuffers

beforeAll(async () => {
  vi.resetModules()
  EnemyPool = (await import("@/game/pools/EnemyPool")).EnemyPool
  Enemy = (await import("@/game/entities/Enemy")).Enemy
  const rules = await import("@/data/crowdSeparation.rules")
  computeSeparation = rules.computeSeparation
  createCrowdBuffers = rules.createCrowdBuffers
})

const makeSprite = () => ({
  x: 0,
  y: 0,
  body: {
    enable: false,
    setVelocity: vi.fn(),
    setCircle: vi.fn(),
    setAllowGravity: vi.fn(),
    setCollideWorldBounds: vi.fn(),
  },
  anims: { isPlaying: true, pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), currentAnim: null },
  on: vi.fn(),
  once: vi.fn(),
  off: vi.fn(),
  play: vi.fn(),
  setScale: vi.fn(),
  setDepth: vi.fn(),
  setActive: vi.fn(),
  setVisible: vi.fn(),
  setPosition: vi.fn(function (this: { x: number; y: number }, nx: number, ny: number) {
    this.x = nx
    this.y = ny
  }),
  setTint: vi.fn(),
  clearTint: vi.fn(),
  setAlpha: vi.fn(),
  setDataEnabled: vi.fn(),
  setData: vi.fn(),
})

const CAMERA = { worldView: { left: -400, top: -300, right: 400, bottom: 300 } }

const makePool = (capacity: number, spacing?: number) => {
  const scene = {
    physics: {
      add: {
        sprite: vi.fn(() => makeSprite()),
        group: vi.fn(() => ({ add: vi.fn() })),
      },
    },
  }
  return new EnemyPool(scene as unknown as Phaser.Scene, capacity, CAMERA, spacing)
}

const spawnAt = (pool: EnemyPoolType, x: number, archetypeId: "grunt" | "brute" = "grunt") => {
  const enemy = pool.acquire()
  if (!enemy) throw new Error("pool full")
  enemy.spawn({ archetypeId, x, y: 10, hp: 5, damage: 1, moveSpeed: 60, xpValue: 1, goldValue: 1 })
  return enemy
}

beforeEach(() => {
  vi.mocked(computeSeparation).mockClear()
  vi.mocked(createCrowdBuffers).mockClear()
})

describe("EnemyPool separation pass", () => {
  it("fills the crowd buffers only from alive enemies and calls computeSeparation once", () => {
    const pool = makePool(6)
    spawnAt(pool, 10)
    const dead = spawnAt(pool, 20)
    spawnAt(pool, 30, "brute")
    pool.release(dead)

    pool.update(16, 0, 0)

    expect(computeSeparation).toHaveBeenCalledTimes(1)
    const [buffers, count] = vi.mocked(computeSeparation).mock.calls[0]
    expect(count).toBe(2)
    expect(Array.from(buffers.x.slice(0, 2))).toEqual([10, 30])
    expect(Array.from(buffers.y.slice(0, 2))).toEqual([10, 10])
    expect(Array.from(buffers.speed.slice(0, 2))).toEqual([60, 60])
    expect(Array.from(buffers.mass.slice(0, 2))).toEqual([
      ARCHETYPE_MASS.grunt,
      ARCHETYPE_MASS.brute,
    ])
  })

  it("passes each enemy its own outX/outY to trackTarget", () => {
    const pool = makePool(4)
    const first = spawnAt(pool, 10)
    const second = spawnAt(pool, 30)
    const trackSpy = vi.spyOn(Enemy.prototype, "trackTarget")

    pool.update(16, 5, 6)

    const byEnemy = new Map(
      trackSpy.mock.contexts.map((context, call) => [context, trackSpy.mock.calls[call]])
    )
    expect(byEnemy.get(first)).toEqual([5, 6, 100, -1, 0.016, false])
    expect(byEnemy.get(second)).toEqual([5, 6, 101, -2, 0.016, true])
    trackSpy.mockRestore()
  })

  it("skips the pass and gives no push when the spacing is 0", () => {
    const pool = makePool(3, 0)
    const enemy = spawnAt(pool, 10)
    const trackSpy = vi.spyOn(Enemy.prototype, "trackTarget")

    pool.update(16, 0, 0)

    expect(computeSeparation).not.toHaveBeenCalled()
    expect(trackSpy).toHaveBeenCalledWith(0, 0, 0, 0, 0.016)
    expect(trackSpy.mock.contexts[0]).toBe(enemy)
    trackSpy.mockRestore()
  })

  it("creates the buffers once, not per frame", () => {
    const pool = makePool(5)
    spawnAt(pool, 10)
    expect(createCrowdBuffers).toHaveBeenCalledTimes(1)
    expect(createCrowdBuffers).toHaveBeenCalledWith(5)

    for (let frame = 0; frame < 20; frame++) pool.update(16, 0, 0)

    expect(createCrowdBuffers).toHaveBeenCalledTimes(1)
  })
})

describe("EnemyPool attacker listener (T038: damage by distance)", () => {
  it("calls the listener for each enemy in the attack state, not for walkers", () => {
    const pool = makePool(4, 0)
    const attacker = spawnAt(pool, 30) // y is 10: about 31.6 px from the origin, inside STOP_DISTANCE
    const walker = spawnAt(pool, 300)
    const listener = vi.fn()
    pool.setAttackerListener(listener)

    pool.update(16, 0, 0)

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(attacker)
    expect(listener).not.toHaveBeenCalledWith(walker)
  })

  it("does nothing without a listener", () => {
    const pool = makePool(2, 0)
    spawnAt(pool, 30)
    expect(() => pool.update(16, 0, 0)).not.toThrow()
  })
})

describe("EnemyPool DEV timings (T041)", () => {
  it("records the separation pass and the enemy loop, and counts the holding enemies", () => {
    vi.stubEnv("DEV", true)
    const pool = makePool(4)
    const timings = new DevTimings()
    pool.setDevTimings(timings)
    spawnAt(pool, 100)
    spawnAt(pool, 200)
    spawnAt(pool, 300)

    pool.update(16, 0, 0)
    pool.update(16, 0, 0)

    expect(timings.separation.count).toBe(2)
    expect(timings.enemyLoop.count).toBe(2)
    // The mocked pass blocks the enemy at index 1 only; it is far enough from the hero to hold.
    expect(timings.holdingEnemies).toBe(1)
    vi.unstubAllEnvs()
  })

  it("measures nothing outside DEV", () => {
    vi.stubEnv("DEV", false)
    const pool = makePool(4)
    const timings = new DevTimings()
    pool.setDevTimings(timings)
    spawnAt(pool, 10)
    const now = vi.spyOn(performance, "now")

    pool.update(16, 0, 0)

    expect(now).not.toHaveBeenCalled()
    expect(timings.separation.count).toBe(0)
    expect(timings.enemyLoop.count).toBe(0)
    now.mockRestore()
    vi.unstubAllEnvs()
  })
})
