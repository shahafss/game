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

const spawnAt = (
  pool: EnemyPoolType,
  x: number,
  archetypeId: "grunt" | "brute" | "shaman" | "bomber" = "grunt"
) => {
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

// Feature 016 T007 (research R6, R7): the pool advances the shaman fire timer and the bomber flash
// in its loop and reports the abilities through one listener.
describe("EnemyPool ability listener (feature 016)", () => {
  it("calls the listener with shot every 2,500 ms for a shaman in range", () => {
    const pool = makePool(2, 0)
    const shaman = spawnAt(pool, 250, "shaman")
    const listener = vi.fn()
    pool.setAbilityListener(listener)

    pool.update(2_499, 0, 0)
    expect(listener).not.toHaveBeenCalled()
    pool.update(1, 0, 0)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(shaman, "shot")
    pool.update(2_499, 0, 0)
    expect(listener).toHaveBeenCalledTimes(1)
    pool.update(1, 0, 0)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("does not fire from out of range, and fires as soon as it is in range", () => {
    const pool = makePool(2, 0)
    const shaman = spawnAt(pool, 600, "shaman")
    const listener = vi.fn()
    pool.setAbilityListener(listener)
    pool.update(5_000, 0, 0)
    expect(listener).not.toHaveBeenCalled()
    shaman.sprite.x = 250
    pool.update(16, 0, 0)
    expect(listener).toHaveBeenCalledWith(shaman, "shot")
  })

  it("does not fire while the shaman is frozen, and fires right after the thaw", () => {
    const pool = makePool(2, 0)
    const shaman = spawnAt(pool, 250, "shaman")
    const listener = vi.fn()
    pool.setAbilityListener(listener)
    // 100 ms short of a shot: without the freeze, the next 1,400 ms would fire it.
    shaman.shamanFire.timerMs = 2_400
    shaman.freeze()
    pool.update(700, 0, 0)
    pool.update(700, 0, 0)
    expect(shaman.isFrozen).toBe(true)
    expect(listener).not.toHaveBeenCalled()
    // The freeze ends during this frame (1.5 s); the timer then needs its last 100 ms.
    pool.update(100, 0, 0)
    expect(shaman.isFrozen).toBe(false)
    expect(listener).not.toHaveBeenCalled()
    pool.update(100, 0, 0)
    expect(listener).toHaveBeenCalledWith(shaman, "shot")
  })

  it("calls the listener with blast 800 ms after the bomber primes, not while frozen", () => {
    const pool = makePool(2, 0)
    const bomber = spawnAt(pool, 50, "bomber")
    const listener = vi.fn()
    pool.setAbilityListener(listener)

    pool.update(16, 0, 0) // starts priming
    expect(bomber.bomber.state).toBe("priming")
    pool.update(400, 0, 0)
    bomber.freeze()
    pool.update(1_000, 0, 0)
    expect(listener).not.toHaveBeenCalled()
    bomber.sprite.anims.resume()
    // Thaw: a freeze lasts 1.5 s of game time.
    pool.update(600, 0, 0)
    expect(bomber.isFrozen).toBe(false)
    pool.update(399, 0, 0)
    expect(listener).not.toHaveBeenCalled()
    pool.update(1, 0, 0)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(bomber, "blast")
  })

  it("lets the listener vanish the bomber inside the loop", () => {
    const pool = makePool(2, 0)
    const bomber = spawnAt(pool, 50, "bomber")
    pool.setAbilityListener((enemy) => pool.vanish(enemy))
    pool.update(16, 0, 0)
    expect(() => pool.update(800, 0, 0)).not.toThrow()
    expect(bomber.alive).toBe(false)
    expect(pool.countAlive()).toBe(0)
  })

  it("does nothing for ordinary types", () => {
    const pool = makePool(2, 0)
    spawnAt(pool, 250)
    const listener = vi.fn()
    pool.setAbilityListener(listener)
    pool.update(10_000, 0, 0)
    expect(listener).not.toHaveBeenCalled()
  })
})
