import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest"
import type * as Phaser from "phaser"
import type * as CrowdRules from "@/data/crowdSeparation.rules"
import type { EnemyPool as EnemyPoolType } from "@/game/pools/EnemyPool"
import type { Enemy as EnemyType } from "@/game/entities/Enemy"
import type { CorpsePool as CorpsePoolType } from "@/game/pools/CorpsePool"
import { ARCHETYPE_MASS } from "@/data/crowd.config"
import { DevTimings } from "@/game/systems/DevTimings"
import { createObstacleField, isInsideObstacle } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { ObstaclePiece } from "@/types/stageLooks"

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
let CorpsePool: typeof CorpsePoolType
let ORC_DEATH_KEY: string
let computeSeparation: typeof CrowdRules.computeSeparation
let createCrowdBuffers: typeof CrowdRules.createCrowdBuffers

beforeAll(async () => {
  vi.resetModules()
  EnemyPool = (await import("@/game/pools/EnemyPool")).EnemyPool
  const enemyModule = await import("@/game/entities/Enemy")
  Enemy = enemyModule.Enemy
  ORC_DEATH_KEY = enemyModule.ORC_TEXTURES.death
  CorpsePool = (await import("@/game/pools/CorpsePool")).CorpsePool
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
  archetypeId: "grunt" | "brute" | "shaman" | "bomber" | "shieldbearer" = "grunt"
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

// Feature 021 T010 (FR-006, FR-013; contracts/obstacles-in-run.md "Movement"; research R4): the
// POST_UPDATE pass that keeps every enemy outside the obstacles.
describe("EnemyPool.resolveObstacles (feature 021)", () => {
  const piece = (halfWidth: number, halfHeight: number, cornerRadius: number): ObstaclePiece => ({
    frame: "test",
    weight: 1,
    shape: { offsetX: 0, offsetY: 0, halfWidth, halfHeight, cornerRadius },
  })
  const fieldOfOne = (rock: ObstaclePiece): ObstacleField =>
    createObstacleField([{ x: 0, y: 0, pieceIndex: 0, flipX: false }], [rock])

  const ROCK = piece(20, 15, 4)
  const STUMP = piece(10, 30, 4)

  const spawnEnemy = (
    pool: EnemyPoolType,
    x: number,
    y: number,
    archetype: "grunt" | "brute" = "grunt"
  ) => {
    const enemy = pool.acquire()
    if (!enemy) throw new Error("pool full")
    enemy.spawn({
      archetypeId: archetype,
      x,
      y,
      hp: 5,
      damage: 1,
      moveSpeed: 60,
      xpValue: 1,
      goldValue: 1,
    })
    return enemy
  }

  it("moves an alive enemy overlapping a rock to just outside it by its bodyRadius", () => {
    const pool = makePool(4)
    const field = fieldOfOne(ROCK)
    const enemy = spawnEnemy(pool, 2, 1)

    pool.resolveObstacles(field, 0, 400)

    expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(false)
    // Out through the nearest side (the top or bottom), exactly corner radius + body radius away.
    expect(Math.abs(enemy.sprite.y)).toBeCloseTo(11 + 4 + enemy.bodyRadius, 3)
    expect(enemy.resolvedX).toBe(enemy.sprite.x)
    expect(enemy.resolvedY).toBe(enemy.sprite.y)
  })

  it("does the same for an elite, with its larger radius", () => {
    const pool = makePool(4)
    const field = fieldOfOne(ROCK)
    const enemy = spawnEnemy(pool, 2, 1, "brute")
    enemy.isElite = true

    pool.resolveObstacles(field, 0, 400)

    expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(false)
    expect(Math.abs(enemy.sprite.y)).toBeCloseTo(11 + 4 + enemy.bodyRadius, 3)
  })

  it("ends a 40 px step across a thin rock before it, never on the far side", () => {
    const pool = makePool(4)
    const field = fieldOfOne(STUMP)
    const enemy = spawnEnemy(pool, -30, 0)
    // Whatever moved it this frame (chase, push, knockback) left it past the rock's centre.
    enemy.sprite.setPosition(10, 0)

    pool.resolveObstacles(field, 0, 400)

    // The steer (R14 step 6) runs along the edge from the step's start, so the enemy stays before
    // the rock (x < 0, outside it) and moves down by the step length towards the hero.
    expect(enemy.sprite.x).toBeLessThan(0)
    expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(false)
    expect(enemy.sprite.y).toBeCloseTo(40, 3)
    expect(enemy.resolvedX).toBe(enemy.sprite.x)
  })

  it("leaves enemies outside untouched and records their position", () => {
    const pool = makePool(4)
    const field = fieldOfOne(ROCK)
    const enemy = spawnEnemy(pool, 200, 100)
    const setPositionCalls = (enemy.sprite.setPosition as ReturnType<typeof vi.fn>).mock.calls
      .length
    enemy.sprite.setPosition(205, 101)

    pool.resolveObstacles(field, 0, 400)

    expect(enemy.sprite.x).toBe(205)
    expect(enemy.sprite.y).toBe(101)
    expect(enemy.resolvedX).toBe(205)
    expect(enemy.resolvedY).toBe(101)
    expect((enemy.sprite.setPosition as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      setPositionCalls + 1
    )
  })

  // Feature 034 T004: a killed enemy is just not alive (no dying state); it is skipped like a
  // released one. Reason for the change: `isDying` was removed (contract C4).
  it("skips killed and released enemies", () => {
    const pool = makePool(4)
    const field = fieldOfOne(ROCK)
    const killed = spawnEnemy(pool, 2, 1)
    const released = spawnEnemy(pool, 3, 1)
    killed.die()
    pool.release(released)
    released.sprite.setPosition(3, 1)

    pool.resolveObstacles(field, 0, 400)

    expect(killed.sprite.x).toBe(2)
    expect(killed.sprite.y).toBe(1)
    expect(released.sprite.x).toBe(3)
    expect(released.sprite.y).toBe(1)
  })

  it("creates nothing", () => {
    const sprite = vi.fn(() => makeSprite())
    const group = vi.fn(() => ({ add: vi.fn() }))
    const scene = { physics: { add: { sprite, group } } }
    const pool = new EnemyPool(scene as unknown as Phaser.Scene, 4, CAMERA)
    const field = fieldOfOne(ROCK)
    spawnEnemy(pool, 2, 1)
    const spritesBefore = sprite.mock.calls.length
    const groupsBefore = group.mock.calls.length

    pool.resolveObstacles(field, 0, 400)

    expect(sprite.mock.calls.length).toBe(spritesBefore)
    expect(group.mock.calls.length).toBe(groupsBefore)
  })

  // Feature 021 T026 (FR-006; research R14): an enemy that meets a rock head-on steers along it.
  describe("steering", () => {
    const placeAndMove = (pool: EnemyPoolType, fromX: number, toX: number, toY: number) => {
      const enemy = spawnEnemy(pool, fromX, -27)
      enemy.sprite.setPosition(toX, toY)
      return enemy
    }

    it("steers a head-on enemy along the edge, towards the hero's side", () => {
      const pool = makePool(4)
      const field = fieldOfOne(ROCK)
      const enemy = spawnEnemy(pool, 0, 0)
      const rest = enemy.bodyRadius + 4 + 11
      // The enemy rests on the rock's top, then the chase step pushes straight down into it.
      enemy.resolvedX = 0
      enemy.resolvedY = -rest
      enemy.sprite.setPosition(0, -rest + 2)

      pool.resolveObstacles(field, -60, 400)

      expect(enemy.steerSide).toBe(-1)
      expect(enemy.sprite.x).toBeCloseTo(-2, 2)
      expect(enemy.sprite.y).toBeCloseTo(-rest, 2)
      expect(enemy.resolvedX).toBe(enemy.sprite.x)
      expect(enemy.resolvedY).toBe(enemy.sprite.y)
      expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(false)
    })

    it("keeps its side across frames while in contact, while the hero is within the slack", () => {
      const pool = makePool(4)
      const field = fieldOfOne(ROCK)
      const enemy = spawnEnemy(pool, 0, 0)
      const rest = enemy.bodyRadius + 4 + 11
      enemy.resolvedX = 0
      enemy.resolvedY = -rest
      enemy.sprite.setPosition(0, -rest + 2)
      pool.resolveObstacles(field, -60, 400)
      expect(enemy.steerSide).toBe(-1)

      enemy.sprite.setPosition(enemy.resolvedX, enemy.resolvedY + 2)
      pool.resolveObstacles(field, 15, 400)

      expect(enemy.steerSide).toBe(-1)
      expect(enemy.sprite.x).toBeCloseTo(-4, 2)
    })

    it("resets the side when the move touches nothing, and at spawn", () => {
      const pool = makePool(4)
      const field = fieldOfOne(ROCK)
      const enemy = spawnEnemy(pool, 200, 100)
      enemy.steerSide = 1
      enemy.sprite.setPosition(203, 100)

      pool.resolveObstacles(field, 0, 400)

      expect(enemy.steerSide).toBe(0)
      enemy.steerSide = -1
      enemy.spawn({
        archetypeId: "grunt",
        x: 300,
        y: 300,
        hp: 5,
        damage: 1,
        moveSpeed: 60,
        xpValue: 1,
        goldValue: 1,
      })
      expect(enemy.steerSide).toBe(0)
    })

    it("never moves an enemy further than its chase step in a frame", () => {
      const pool = makePool(4)
      const field = fieldOfOne(ROCK)
      const enemy = spawnEnemy(pool, 0, 0)
      const rest = enemy.bodyRadius + 4 + 11
      // A 45 degree press into the top-right corner region: it slides and steers within one step.
      enemy.resolvedX = 12
      enemy.resolvedY = -rest
      enemy.sprite.setPosition(12 + 1.5, -rest + 1.5)
      const step = Math.hypot(1.5, 1.5)

      pool.resolveObstacles(field, 0, 400)

      const moved = Math.hypot(enemy.sprite.x - 12, enemy.sprite.y + rest)
      expect(moved).toBeLessThanOrEqual(step + 0.05)
      expect(isInsideObstacle(field, enemy.sprite.x, enemy.sprite.y, enemy.bodyRadius)).toBe(false)
    })

    it("leaves a far enemy untouched and creates nothing", () => {
      const pool = makePool(4)
      const field = fieldOfOne(ROCK)
      const enemy = placeAndMove(pool, 500, 503, -27)

      pool.resolveObstacles(field, 0, 400)

      expect(enemy.sprite.x).toBe(503)
      expect(enemy.sprite.y).toBe(-27)
      expect(enemy.steerSide).toBe(0)
    })
  })
})

// Feature 029 T006 (research R2; contracts/object-pool.md): the pool starts at initialSize and
// grows; an enemy built by growth is set up like a prewarmed one.
describe("EnemyPool growth (feature 029)", () => {
  const buildGrowing = (capacity: number, initialSize: number, shieldArcs?: unknown) => {
    const groupAdd = vi.fn()
    const scene = {
      physics: {
        add: {
          sprite: vi.fn(() => makeSprite()),
          group: vi.fn(() => ({ add: groupAdd })),
        },
      },
    }
    const pool = new EnemyPool(
      scene as unknown as Phaser.Scene,
      capacity,
      CAMERA,
      undefined,
      (shieldArcs ?? null) as never,
      initialSize
    )
    return { pool, groupAdd }
  }

  it("builds only initialSize enemies at the start and keeps the crowd buffers at the capacity", () => {
    const { pool } = buildGrowing(100, 8)

    expect(pool.all).toHaveLength(8)
    expect(vi.mocked(createCrowdBuffers)).toHaveBeenLastCalledWith(100)
  })

  it("freeSlots counts against the capacity, not the built size", () => {
    const { pool } = buildGrowing(100, 8)
    expect(pool.freeSlots()).toBe(100)

    spawnAt(pool, 0)
    spawnAt(pool, 10)

    expect(pool.freeSlots()).toBe(98)
  })

  it("grows when the built enemies are all alive, up to the capacity", () => {
    const { pool } = buildGrowing(40, 2)

    for (let taken = 0; taken < 40; taken++) spawnAt(pool, taken)

    expect(pool.all).toHaveLength(40)
    expect(pool.acquire()).toBeNull()
    expect(pool.freeSlots()).toBe(0)
  })

  it("puts an enemy built by growth in the physics group, with the current hit listener", () => {
    const { pool, groupAdd } = buildGrowing(10, 1)
    const listener = vi.fn()
    pool.setHitListener(listener)
    spawnAt(pool, 0)

    const grown = spawnAt(pool, 1)
    grown.applyDamage(2)

    // One chunk is 32, but only 9 slots are left under the cap of 10
    expect(pool.all).toHaveLength(10)
    expect(groupAdd).toHaveBeenCalledTimes(pool.all.length)
    expect(listener).toHaveBeenCalledWith(grown, 2)
  })

  it("gives an enemy built by growth the shield arcs", () => {
    const arc = { setScale: vi.fn() }
    const arcs = { take: vi.fn(() => arc), give: vi.fn() }
    const { pool } = buildGrowing(10, 1, arcs)
    spawnAt(pool, 0)

    spawnAt(pool, 1, "shieldbearer")

    expect(arcs.take).toHaveBeenCalledTimes(1)
  })
})

// Feature 034 T004 (contract C4; research R1; FR-005): a kill frees the enemy's slot at once, as
// before this feature, so the spawn order and the pool indices stay the same; the pool deals only
// with alive enemies.
describe("EnemyPool after a kill (feature 034)", () => {
  /** Every `animationcomplete` handler ever registered on the sprite, with `on` or `once`. */
  const fireDeathComplete = (enemy: EnemyType): void => {
    const sprite = enemy.sprite as unknown as {
      on: ReturnType<typeof vi.fn>
      once: ReturnType<typeof vi.fn>
    }
    const calls = [...sprite.on.mock.calls, ...sprite.once.mock.calls]
    for (const [event, handler] of calls) {
      if (event === "animationcomplete") handler({ key: ORC_DEATH_KEY })
    }
  }

  it("hands the killed enemy's slot to the next acquire()", () => {
    const pool = makePool(5)
    spawnAt(pool, 10)
    const killed = spawnAt(pool, 20)
    spawnAt(pool, 30)
    const killedIndex = pool.all.indexOf(killed)

    killed.die()

    const next = pool.acquire()
    expect(next).toBe(killed)
    expect(pool.all.indexOf(next as EnemyType)).toBe(killedIndex)
  })

  it("counts the slot as free at once", () => {
    const pool = makePool(4)
    const killed = spawnAt(pool, 10)
    spawnAt(pool, 20)
    expect(pool.freeSlots()).toBe(2)

    killed.die()

    expect(pool.freeSlots()).toBe(3)
    expect(pool.countAlive()).toBe(1)
  })

  it("release, vanish and vanishAll ignore a killed enemy", () => {
    const pool = makePool(4)
    const killed = spawnAt(pool, 10)
    const alive = spawnAt(pool, 20)
    killed.die()
    const killedReset = vi.spyOn(killed, "reset")

    pool.release(killed)
    pool.vanish(killed)
    pool.vanishAll()

    expect(killedReset).not.toHaveBeenCalled()
    expect(alive.alive).toBe(false)
    expect(pool.freeSlots()).toBe(4)
  })

  it("does not track or update a killed enemy", () => {
    const pool = makePool(4)
    const killed = spawnAt(pool, 10)
    const alive = spawnAt(pool, 300)
    killed.die()
    const trackSpy = vi.spyOn(Enemy.prototype, "trackTarget")
    const updateSpy = vi.spyOn(Enemy.prototype, "update")

    pool.update(16, 0, 0)

    expect(trackSpy.mock.contexts).toEqual([alive])
    expect(updateSpy.mock.contexts).toEqual([alive])
    trackSpy.mockRestore()
    updateSpy.mockRestore()
  })

  it("never releases the enemy a second time for the same kill", () => {
    const pool = makePool(2)
    const killed = spawnAt(pool, 10)
    killed.die()
    // The slot is taken by a new spawn; a late death-clip end must not free it.
    const respawned = spawnAt(pool, 200)
    expect(respawned).toBe(killed)
    const releaseSpy = vi.spyOn(pool.pool, "release")

    fireDeathComplete(respawned)

    expect(respawned.alive).toBe(true)
    expect(releaseSpy).not.toHaveBeenCalled()
    expect(pool.countAlive()).toBe(1)
  })

  // SC-003: spawns due while killed enemies are dying, at the enemy cap.
  it("at the cap, k kills free k slots for the next k spawns while k corpses play at the death points", () => {
    const corpseSprites: ReturnType<typeof makeSprite>[] = []
    const scene = {
      physics: {
        add: {
          sprite: vi.fn(() => makeSprite()),
          group: vi.fn(() => ({ add: vi.fn() })),
        },
      },
      add: {
        sprite: vi.fn(() => {
          const sprite = makeSprite()
          corpseSprites.push(sprite)
          return sprite
        }),
      },
    }
    const capacity = 6
    const pool = new EnemyPool(scene as unknown as Phaser.Scene, capacity, CAMERA)
    const corpses = new CorpsePool(scene as unknown as Phaser.Scene, 8, 8)
    // Building a corpse resets it; only what happens after the kills counts below.
    corpseSprites.forEach((sprite) => sprite.anims.stop.mockClear())
    for (let index = 0; index < capacity; index++) spawnAt(pool, index * 50)
    expect(pool.freeSlots()).toBe(0)
    expect(pool.acquire()).toBeNull()

    const killedIndices = [1, 3, 4]
    const killed = killedIndices.map((index) => pool.all[index])
    const deathPoints = killed.map((enemy) => ({ x: enemy.sprite.x, y: enemy.sprite.y }))
    for (const enemy of killed) {
      corpses.spawnFrom(enemy)
      enemy.die()
    }

    expect(pool.freeSlots()).toBe(killed.length)
    const respawned = killed.map((_, order) => spawnAt(pool, 1_000 + order))
    expect(respawned).toEqual(killed)
    expect(pool.freeSlots()).toBe(0)

    expect(corpses.countAlive()).toBe(killed.length)
    const playingCorpses = corpseSprites.filter(
      (sprite) => (sprite.setVisible.mock.lastCall?.[0] as boolean | undefined) === true
    )
    expect(playingCorpses).toHaveLength(killed.length)
    playingCorpses.forEach((sprite, order) => {
      expect(sprite.x).toBe(deathPoints[order].x)
      expect(sprite.y).toBe(deathPoints[order].y)
      expect(sprite.play).toHaveBeenLastCalledWith(ORC_DEATH_KEY)
      expect(sprite.anims.stop).not.toHaveBeenCalled()
    })
  })
})
