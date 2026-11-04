import { beforeAll, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import type * as ObjectPoolModule from "@/game/pools/ObjectPool"
import type { EnemyPool as EnemyPoolType } from "@/game/pools/EnemyPool"
import type { BossDirector as BossDirectorType } from "@/game/systems/BossDirector"
import type { Boss as BossType } from "@/game/entities/Boss"
import type { Player } from "@/game/entities/Player"
import type { HitListener } from "@/game/entities/HitListener"
import { createPlayerStub, createSceneStub } from "../../helpers/phaserStub"
import { TEST_RUN_SEED } from "../../helpers/runRandomFixture"

// Feature 011 T012 review follow-up (guarding): `EnemyPool.setHitListener` and
// `BossDirector.setHitListener` reach every entity, the ones that exist when the listener is set
// and the ones the pool's factory creates afterwards. The real pools build all their entities up
// front, so "created after" is unreachable with them; this file swaps ObjectPool for a lazy pool
// that runs the factory on the first acquire of each slot.

vi.mock("@/game/pools/ObjectPool", async (importOriginal) => {
  const original = await importOriginal<typeof ObjectPoolModule>()
  class LazyObjectPool<T extends ObjectPoolModule.Poolable> extends original.ObjectPool<T> {
    private readonly created: T[] = []
    private readonly make: (index: number) => T
    private readonly slots: number

    constructor(factory: (index: number) => T, capacity: number, label?: string) {
      // The base class would call the factory for every slot now; give it none.
      super(factory, 0, label)
      this.make = factory
      this.slots = capacity
    }

    override acquire(): T | null {
      for (const item of this.created) {
        if (!item.alive) {
          item.alive = true
          return item
        }
      }
      if (this.created.length >= this.slots) return null
      const instance = this.make(this.created.length)
      instance.alive = true
      this.created.push(instance)
      return instance
    }

    override get all(): readonly T[] {
      return this.created
    }
  }
  return { ...original, ObjectPool: LazyObjectPool }
})

let EnemyPool: typeof EnemyPoolType
let BossDirector: typeof BossDirectorType
let Boss: typeof BossType

beforeAll(async () => {
  vi.resetModules()
  EnemyPool = (await import("@/game/pools/EnemyPool")).EnemyPool
  BossDirector = (await import("@/game/systems/BossDirector")).BossDirector
  Boss = (await import("@/game/entities/Boss")).Boss
})

const BOSS_STATS = { x: 0, y: 0, hp: 1000, damage: 10, moveSpeed: 10, xpValue: 1, goldValue: 1 }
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

describe("EnemyPool.setHitListener", () => {
  const buildPool = () => {
    const scene = {
      physics: {
        add: {
          sprite: vi.fn(() => makeEnemySprite()),
          group: vi.fn(() => ({ add: vi.fn() })),
        },
      },
    }
    return new EnemyPool(scene as unknown as Phaser.Scene, 4)
  }

  it("reaches an enemy created before the call and one created after it", () => {
    const pool = buildPool()
    const before = pool.acquire()
    if (!before) throw new Error("pool exhausted")
    before.spawn(ENEMY_STATS)
    const listener = vi.fn<HitListener>()

    pool.setHitListener(listener)
    const after = pool.acquire()
    if (!after) throw new Error("pool exhausted")
    after.spawn(ENEMY_STATS)
    before.applyDamage(10)
    after.applyDamage(20)

    expect(listener).toHaveBeenCalledTimes(2)
    expect(listener).toHaveBeenNthCalledWith(1, before, 10)
    expect(listener).toHaveBeenNthCalledWith(2, after, 20)
  })

  it("stops reaching enemies once the listener is set to null", () => {
    const pool = buildPool()
    const enemy = pool.acquire()
    if (!enemy) throw new Error("pool exhausted")
    enemy.spawn(ENEMY_STATS)
    const listener = vi.fn<HitListener>()
    pool.setHitListener(listener)

    pool.setHitListener(null)
    enemy.applyDamage(10)

    expect(listener).not.toHaveBeenCalled()
  })
})

describe("BossDirector.setHitListener", () => {
  const buildDirector = () =>
    new BossDirector(
      createSceneStub() as unknown as Phaser.Scene,
      createPlayerStub() as unknown as Player,
      {
        onLootCollected: vi.fn(),
        spawnSpilled: vi.fn(() => true),
        spawnSpilledMaterial: vi.fn(() => true),
        runSeed: TEST_RUN_SEED,
        stageNumber: 1,
        difficulty: "normal",
        materialDropScales: { scroll: 0.001, stone: 0.001, purity: 0.0002 },
      }
    )

  it("reaches a boss created before the call and one created after it", () => {
    const director = buildDirector()
    director.spawnBoss(1, 0, 0)
    const listener = vi.fn<HitListener>()

    director.setHitListener(listener)
    director.spawnBoss(1, 10, 10)
    const bosses = director.allBosses.filter((boss) => boss.alive)
    expect(bosses).toHaveLength(2)
    bosses[0].applyDamage(7)
    bosses[1].applyDamage(9)

    expect(listener).toHaveBeenCalledTimes(2)
    expect(listener).toHaveBeenNthCalledWith(1, bosses[0], 7)
    expect(listener).toHaveBeenNthCalledWith(2, bosses[1], 9)
  })
})

describe("Boss.applyDamage and the hit listener", () => {
  const buildBoss = (hp: number) => {
    const boss = new Boss(createSceneStub() as unknown as Phaser.Scene)
    boss.spawn({ ...BOSS_STATS, hp })
    return boss
  }

  it("reports min(amount, hp): the damage actually dealt", () => {
    const listener = vi.fn<HitListener>()
    const boss = buildBoss(30)
    boss.setHitListener(listener)

    boss.applyDamage(10)
    expect(listener).toHaveBeenLastCalledWith(boss, 10)

    // 20 hp left: a 50-damage hit deals only 20.
    const lethal = boss.applyDamage(50)

    expect(lethal).toBe(true)
    expect(listener).toHaveBeenLastCalledWith(boss, 20)
  })

  it("never freezes: a boss is not a freezable target", () => {
    expect(buildBoss(10).freezable).toBe(false)
  })

  it("calls no listener on a dead boss", () => {
    const listener = vi.fn<HitListener>()
    const boss = new Boss(createSceneStub() as unknown as Phaser.Scene)
    boss.setHitListener(listener)

    expect(boss.applyDamage(5)).toBe(false)
    expect(listener).not.toHaveBeenCalled()
  })
})
