import { describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { EnemyAbilitySystem } from "@/game/systems/EnemyAbilitySystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { EnemySpawnOptions } from "@/game/entities/Enemy"
import { scaleEnemyStats } from "@/data/enemies.config"
import { SPAWN_WORLD_PAD_PX } from "@/data/spawnPoints.rules"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import { SPLITTER_COPY_OFFSETS, splitShare } from "@/data/enemyBehaviour.rules"
import {
  BLAST_RING_POOL_SIZE,
  BLOCK_SPARK_POOL_SIZE,
  SPLITTER_COPIES,
} from "@/data/enemyTypes.config"

// Feature 016 T009 (research R7, R9; FR-006, FR-008, FR-017, FR-019): blasts, the split queue and
// the copies. The enemy pool and the scene are small fakes.

const STAGE_TIME_MS = 120_000
const STAGE_NUMBER = 10
const QUEUE_CAPACITY = 256

const makeImage = () => ({
  setDepth: vi.fn(),
  setPosition: vi.fn(),
  setVisible: vi.fn(),
  setActive: vi.fn(),
  setScale: vi.fn(),
  setAlpha: vi.fn(),
})

const makeScene = () => {
  const images: Array<ReturnType<typeof makeImage>> = []
  const graphics = {
    lineStyle: vi.fn(),
    strokeCircle: vi.fn(),
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
    generateTexture: vi.fn(),
    destroy: vi.fn(),
  }
  const scene = {
    textures: { exists: vi.fn(() => false) },
    make: { graphics: vi.fn(() => graphics) },
    add: {
      image: vi.fn(() => {
        const image = makeImage()
        images.push(image)
        return image
      }),
    },
  }
  return { scene: scene as unknown as Phaser.Scene, images, add: scene.add }
}

const makeFakeEnemy = (x: number, y: number, damage = 30) =>
  ({ sprite: { x, y }, damage, alive: true }) as unknown as Enemy

const makeSystem = (freeSlots = 10) => {
  const built = makeScene()
  const spawned: EnemySpawnOptions[] = []
  let remaining = freeSlots
  const enemies = {
    acquire: vi.fn(() => {
      if (remaining <= 0) return null
      remaining--
      return { spawn: vi.fn((options: EnemySpawnOptions) => spawned.push(options)) }
    }),
    vanish: vi.fn(),
  }
  const hero = { x: 0, y: 0 }
  const onHeroBlast = vi.fn()
  const system = new EnemyAbilitySystem(
    built.scene,
    enemies as unknown as ConstructorParameters<typeof EnemyAbilitySystem>[1],
    hero,
    onHeroBlast
  )
  return { ...built, system, enemies, hero, onHeroBlast, spawned }
}

describe("EnemyAbilitySystem.onBlast", () => {
  it("damages the hero only inside 80 px and vanishes the bomber either way", () => {
    const { system, enemies, onHeroBlast, hero } = makeSystem()
    hero.x = 79
    const near = makeFakeEnemy(0, 0, 33)
    system.onBlast(near)
    expect(onHeroBlast).toHaveBeenCalledTimes(1)
    expect(onHeroBlast).toHaveBeenCalledWith(33)
    expect(enemies.vanish).toHaveBeenCalledWith(near)

    hero.x = 81
    const far = makeFakeEnemy(0, 0, 33)
    system.onBlast(far)
    expect(onHeroBlast).toHaveBeenCalledTimes(1)
    expect(enemies.vanish).toHaveBeenCalledWith(far)
  })

  it("hits at exactly 80 px", () => {
    const { system, onHeroBlast, hero } = makeSystem()
    hero.y = 80
    system.onBlast(makeFakeEnemy(0, 0, 5))
    expect(onHeroBlast).toHaveBeenCalledWith(5)
  })

  it("plays a ring at the bomber's position and creates its images once", () => {
    const { system, add, images } = makeSystem()
    const created = add.image.mock.calls.length
    expect(created).toBe(BLAST_RING_POOL_SIZE + BLOCK_SPARK_POOL_SIZE)
    system.onBlast(makeFakeEnemy(40, 50))
    const shown = images.filter((image) => image.setPosition.mock.calls.length > 0)
    expect(shown).toHaveLength(1)
    expect(shown[0].setPosition).toHaveBeenCalledWith(40, 50)
    expect(add.image.mock.calls.length).toBe(created)
  })

  it("keeps working after more blasts than ring images", () => {
    const { system, onHeroBlast, hero } = makeSystem()
    hero.x = 10
    for (let count = 0; count < BLAST_RING_POOL_SIZE + 5; count++) {
      system.onBlast(makeFakeEnemy(0, 0, 1))
    }
    expect(onHeroBlast).toHaveBeenCalledTimes(BLAST_RING_POOL_SIZE + 5)
  })

  it("records no kill: it calls nothing but the hero damage and the vanish", () => {
    const { system, enemies } = makeSystem()
    system.onBlast(makeFakeEnemy(0, 0))
    expect(enemies.acquire).not.toHaveBeenCalled()
    expect(enemies.vanish).toHaveBeenCalledTimes(1)
  })
})

describe("EnemyAbilitySystem split queue", () => {
  it("spawns nothing until the next update", () => {
    const { system, spawned } = makeSystem()
    system.queueSplit(100, 200, 1000, 5, 6)
    expect(spawned).toHaveLength(0)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    expect(spawned).toHaveLength(SPLITTER_COPIES)
  })

  it("spawns three copies at the fixed offsets with 30 percent HP and their shares", () => {
    const { system, spawned } = makeSystem()
    system.queueSplit(100, 200, 1001, 5, 6)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)

    const copyStats = scaleEnemyStats("splitterCopy", STAGE_TIME_MS, STAGE_NUMBER)
    for (let index = 0; index < SPLITTER_COPIES; index++) {
      const options = spawned[index]
      expect(options.archetypeId).toBe("splitterCopy")
      expect(options.x).toBeCloseTo(100 + SPLITTER_COPY_OFFSETS[index].x)
      expect(options.y).toBeCloseTo(200 + SPLITTER_COPY_OFFSETS[index].y)
      expect(options.hp).toBe(Math.round(0.3 * 1001))
      expect(options.damage).toBe(copyStats.damage)
      expect(options.moveSpeed).toBe(copyStats.moveSpeed)
      expect(options.xpValue).toBe(splitShare(5, 3, index))
      expect(options.goldValue).toBe(splitShare(6, 3, index))
    }
    expect(spawned.map((options) => options.xpValue)).toEqual([1, 1, 3])
    expect(spawned.map((options) => options.goldValue)).toEqual([2, 2, 2])
  })

  // Feature 034 T016 (research R6; contract C6): copies start inside the spawn area (the world
  // inset by 48 px); a copy that was inside keeps exactly today's position.
  it("spawns the copies of a split in the middle of the map at exactly the fixed offsets", () => {
    const { system, spawned } = makeSystem()
    system.queueSplit(100, 200, 1001, 5, 6)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    for (let index = 0; index < SPLITTER_COPIES; index++) {
      expect(spawned[index].x).toBe(100 + SPLITTER_COPY_OFFSETS[index].x)
      expect(spawned[index].y).toBe(200 + SPLITTER_COPY_OFFSETS[index].y)
    }
  })

  it("keeps the copies of a split near a border inside the spawn area", () => {
    const limit = WORLD_MAX_PX - SPAWN_WORLD_PAD_PX
    const deaths = [
      [WORLD_MAX_PX - 10, WORLD_MIN_PX + 10],
      [WORLD_MIN_PX + 10, WORLD_MAX_PX - 10],
      [0, WORLD_MAX_PX - 5],
      [WORLD_MIN_PX + 5, 0],
    ]
    for (const [deathX, deathY] of deaths) {
      const { system, spawned } = makeSystem()
      system.queueSplit(deathX, deathY, 1001, 5, 6)
      system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
      expect(spawned).toHaveLength(SPLITTER_COPIES)
      for (const options of spawned) {
        expect(Math.abs(options.x)).toBeLessThanOrEqual(limit)
        expect(Math.abs(options.y)).toBeLessThanOrEqual(limit)
      }
    }
  })

  it("processes the queue once", () => {
    const { system, spawned } = makeSystem()
    system.queueSplit(0, 0, 100, 5, 6)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    expect(spawned).toHaveLength(SPLITTER_COPIES)
  })

  it("spawns only copies 0 and 1 with two free slots (the third share is lost)", () => {
    const { system, spawned } = makeSystem(2)
    system.queueSplit(0, 0, 100, 5, 6)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    expect(spawned).toHaveLength(2)
    expect(spawned.map((options) => options.xpValue)).toEqual([1, 1])
  })

  it("clear() empties the queue", () => {
    const { system, spawned } = makeSystem()
    system.queueSplit(0, 0, 100, 5, 6)
    system.clear()
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    expect(spawned).toHaveLength(0)
  })

  it("holds 256 entries and drops further ones", () => {
    const { system, spawned } = makeSystem(10_000)
    for (let count = 0; count < QUEUE_CAPACITY + 10; count++) system.queueSplit(0, 0, 100, 3, 3)
    system.update(16, STAGE_TIME_MS, STAGE_NUMBER)
    expect(spawned).toHaveLength(QUEUE_CAPACITY * SPLITTER_COPIES)
  })
})

describe("EnemyAbilitySystem effects", () => {
  it("plays a block spark at the point from the spark pool", () => {
    const { system, images } = makeSystem()
    system.playBlockSpark(7, 8)
    const shown = images.filter((image) => image.setPosition.mock.calls.length > 0)
    expect(shown).toHaveLength(1)
    expect(shown[0].setPosition).toHaveBeenCalledWith(7, 8)
  })

  it("hides a ring after its short life", () => {
    const { system, images } = makeSystem()
    system.onBlast(makeFakeEnemy(0, 0))
    const ring = images.find((image) => image.setPosition.mock.calls.length > 0)
    system.update(1000, STAGE_TIME_MS, STAGE_NUMBER)
    expect(ring?.setVisible).toHaveBeenLastCalledWith(false)
  })
})
