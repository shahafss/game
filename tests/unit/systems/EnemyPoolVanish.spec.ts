import { describe, it, expect, vi } from "vitest"
import type * as Phaser from "phaser"
import { EnemyPool } from "@/game/pools/EnemyPool"

// Feature 015 T016 (research R6; FR-011): a boss phase vanishes every regular enemy with no
// rewards. `vanishAll` resets alive and dying enemies and calls nothing.

const ENEMY_STATS = {
  archetypeId: "grunt",
  x: 0,
  y: 0,
  hp: 100,
  damage: 5,
  moveSpeed: 80,
  xpValue: 1,
  goldValue: 1,
} as const

const makeEnemySprite = () => ({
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
  setPosition: vi.fn(),
  setTint: vi.fn(),
  clearTint: vi.fn(),
  setAlpha: vi.fn(),
  setDataEnabled: vi.fn(),
  setData: vi.fn(),
})

const makePool = (capacity = 6) => {
  const scene = {
    physics: {
      add: {
        sprite: vi.fn(() => makeEnemySprite()),
        group: vi.fn(() => ({ add: vi.fn() })),
      },
    },
  }
  return new EnemyPool(scene as unknown as Phaser.Scene, capacity)
}

describe("EnemyPool.vanishAll", () => {
  it("releases every alive enemy", () => {
    const pool = makePool()
    for (let count = 0; count < 4; count++) pool.acquire()?.spawn({ ...ENEMY_STATS })
    expect(pool.countAlive()).toBe(4)
    pool.vanishAll()
    expect(pool.countAlive()).toBe(0)
    expect(pool.freeSlots()).toBe(6)
  })

  it("resets a dying enemy too and never runs its death callback", () => {
    const pool = makePool()
    const dyingEnemy = pool.acquire()
    dyingEnemy?.spawn({ ...ENEMY_STATS })
    const onDeathComplete = vi.fn()
    dyingEnemy?.die(onDeathComplete)
    expect(dyingEnemy?.isDying).toBe(true)

    pool.vanishAll()

    expect(dyingEnemy?.isDying).toBe(false)
    expect(dyingEnemy?.alive).toBe(false)
    expect(onDeathComplete).not.toHaveBeenCalled()
  })

  it("leaves a pool that can spawn again", () => {
    const pool = makePool(2)
    pool.acquire()?.spawn({ ...ENEMY_STATS })
    pool.acquire()?.spawn({ ...ENEMY_STATS })
    expect(pool.acquire()).toBeNull()
    pool.vanishAll()
    expect(pool.acquire()).not.toBeNull()
  })
})

// Feature 016 T007: vanish(enemy) releases one enemy with no callback (the bomber after its blast).
describe("EnemyPool.vanish", () => {
  it("releases one alive enemy and leaves the others", () => {
    const pool = makePool(4)
    const first = pool.acquire()
    const second = pool.acquire()
    first?.spawn({ ...ENEMY_STATS })
    second?.spawn({ ...ENEMY_STATS })
    if (!first) throw new Error("pool empty")

    pool.vanish(first)

    expect(first.alive).toBe(false)
    expect(second?.alive).toBe(true)
    expect(pool.countAlive()).toBe(1)
  })

  it("resets a dying enemy without running its death callback", () => {
    const pool = makePool()
    const dyingEnemy = pool.acquire()
    if (!dyingEnemy) throw new Error("pool empty")
    dyingEnemy.spawn({ ...ENEMY_STATS })
    const onDeathComplete = vi.fn()
    dyingEnemy.die(onDeathComplete)

    pool.vanish(dyingEnemy)

    expect(dyingEnemy.isDying).toBe(false)
    expect(onDeathComplete).not.toHaveBeenCalled()
  })

  it("is a no-op for an enemy that is already gone", () => {
    const pool = makePool()
    const enemy = pool.acquire()
    if (!enemy) throw new Error("pool empty")
    enemy.spawn({ ...ENEMY_STATS })
    pool.vanish(enemy)
    expect(() => pool.vanish(enemy)).not.toThrow()
    expect(pool.freeSlots()).toBe(6)
  })
})
