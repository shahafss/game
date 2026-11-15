import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type * as Phaser from "phaser"
import { CorpsePool } from "@/game/pools/CorpsePool"
import { Enemy, HIT_FLASH_TINT, ORC_TEXTURES } from "@/game/entities/Enemy"
import {
  CORPSE_CAP,
  CORPSE_DEPTH,
  CORPSE_POOL_INITIAL,
  POOL_GROWTH_CHUNK,
} from "@/data/crowd.config"
import { ELITE_TINT, ENEMY_TRAITS } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"

// Feature 034 T002 (contract C5; research R2, R3; data-model "Corpse"): a killed enemy's death clip
// plays on a view-only corpse sprite from its own bounded pool, so no spawn can cut it short.

type Handler = (...args: unknown[]) => void

/** A sprite mock like the other pool specs use, which also records its event handlers. */
const makeSprite = () => {
  const handlers = new Map<string, Handler[]>()
  const sprite = {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    depth: 0,
    active: true,
    visible: true,
    tint: null as number | null,
    body: {
      enable: false,
      setVelocity: vi.fn(),
      setCircle: vi.fn(),
      setAllowGravity: vi.fn(),
      setCollideWorldBounds: vi.fn(),
    },
    anims: {
      isPlaying: false,
      pause: vi.fn(),
      resume: vi.fn(),
      stop: vi.fn(),
      currentAnim: null,
    } as
      | {
          isPlaying: boolean
          pause: ReturnType<typeof vi.fn>
          resume: ReturnType<typeof vi.fn>
          stop: ReturnType<typeof vi.fn>
          currentAnim: null
        }
      | undefined,
    on: vi.fn((event: string, handler: Handler) => {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
      return sprite
    }),
    once: vi.fn(),
    off: vi.fn(),
    play: vi.fn(function (this: { anims?: { isPlaying: boolean } }) {
      if (this.anims) this.anims.isPlaying = true
    }),
    setScale: vi.fn(function (this: { scaleX: number; scaleY: number }, sx: number, sy?: number) {
      this.scaleX = sx
      this.scaleY = sy ?? sx
    }),
    setDepth: vi.fn(function (this: { depth: number }, value: number) {
      this.depth = value
    }),
    setActive: vi.fn(function (this: { active: boolean }, value: boolean) {
      this.active = value
    }),
    setVisible: vi.fn(function (this: { visible: boolean }, value: boolean) {
      this.visible = value
    }),
    setPosition: vi.fn(function (this: { x: number; y: number }, nx: number, ny: number) {
      this.x = nx
      this.y = ny
    }),
    setTint: vi.fn(function (this: { tint: number | null }, value: number) {
      this.tint = value
    }),
    clearTint: vi.fn(function (this: { tint: number | null }) {
      this.tint = null
    }),
    setAlpha: vi.fn(),
    setDataEnabled: vi.fn(),
    setData: vi.fn(),
    /** Test helper: fires `event` on every handler registered with `on`. */
    emit: (event: string, ...args: unknown[]) => {
      for (const handler of handlers.get(event) ?? []) handler(...args)
    },
  }
  return sprite
}

type SpriteMock = ReturnType<typeof makeSprite>

/** A scene whose `add.sprite` builds the corpse sprites and `physics.add.sprite` the enemy ones. */
const makeScene = () => {
  const corpseSprites: SpriteMock[] = []
  const scene = {
    add: {
      sprite: vi.fn(() => {
        const sprite = makeSprite()
        corpseSprites.push(sprite)
        return sprite
      }),
    },
    physics: { add: { sprite: vi.fn(() => makeSprite()) } },
  }
  return { scene, corpseSprites }
}

/** The death clip as the `animationcomplete` event passes it. */
const completeDeath = (sprite: SpriteMock): void =>
  sprite.emit("animationcomplete", { key: ORC_TEXTURES.death })

let enemyScene: ReturnType<typeof makeScene>

const makeEnemy = (x: number, y: number, archetypeId: EnemyArchetype = "grunt") => {
  const enemy = new Enemy(enemyScene.scene as unknown as Phaser.Scene)
  enemy.spawn({ archetypeId, x, y, hp: 10, damage: 1, moveSpeed: 60, xpValue: 1, goldValue: 1 })
  return enemy
}

const buildPool = (capacity?: number, initialSize?: number) => {
  const { scene, corpseSprites } = makeScene()
  const pool = new CorpsePool(scene as unknown as Phaser.Scene, capacity, initialSize)
  return { pool, scene, corpseSprites }
}

/** The corpse sprites that are playing now (active and visible). */
const playing = (sprites: SpriteMock[]) => sprites.filter((sprite) => sprite.active)

beforeEach(() => {
  enemyScene = makeScene()
  vi.spyOn(console, "warn").mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("CorpsePool.spawnFrom copies the enemy's look", () => {
  it("starts a corpse at the enemy's position and scale, playing the death clip at CORPSE_DEPTH", () => {
    const { pool, corpseSprites } = buildPool()
    const enemy = makeEnemy(120, -45, "brute")

    pool.spawnFrom(enemy)

    const [sprite] = playing(corpseSprites)
    expect(playing(corpseSprites)).toHaveLength(1)
    expect(sprite.x).toBe(120)
    expect(sprite.y).toBe(-45)
    expect(sprite.scaleX).toBe(enemy.sprite.scaleX)
    expect(sprite.scaleY).toBe(enemy.sprite.scaleY)
    expect(sprite.depth).toBe(CORPSE_DEPTH)
    expect(sprite.visible).toBe(true)
    expect(sprite.active).toBe(true)
    expect(sprite.play).toHaveBeenLastCalledWith(ORC_TEXTURES.death)
    expect(pool.countAlive()).toBe(1)
  })

  it("keeps the elite size and tint", () => {
    const { pool, corpseSprites } = buildPool()
    const elite = makeEnemy(10, 20, "elite")
    elite.isElite = true
    elite.baseTint = ELITE_TINT
    elite.sprite.setScale(elite.sprite.scaleX * 1.5)

    pool.spawnFrom(elite)

    const [sprite] = playing(corpseSprites)
    expect(sprite.scaleX).toBe(elite.sprite.scaleX)
    expect(sprite.tint).toBe(ELITE_TINT)
  })

  it("keeps a tinted type's tint and leaves a plain type untinted", () => {
    const { pool, corpseSprites } = buildPool()
    pool.spawnFrom(makeEnemy(0, 0, "swarmer"))
    pool.spawnFrom(makeEnemy(5, 0, "grunt"))

    const [swarmerCorpse, gruntCorpse] = playing(corpseSprites)
    expect(swarmerCorpse.tint).toBe(ENEMY_TRAITS.swarmer.look.tint)
    expect(ENEMY_TRAITS.grunt.look.tint).toBeNull()
    expect(gruntCorpse.tint).toBeNull()
    expect(gruntCorpse.setTint).not.toHaveBeenCalled()
  })

  it("shows the hit flash the enemy had at the kill, then its base tint once update counted it down", () => {
    const { pool, corpseSprites } = buildPool()
    const enemy = makeEnemy(0, 0, "swarmer")
    enemy.applyDamage(1)
    expect(enemy.hitFlashRemainingMs).toBeGreaterThan(0)
    // 30 ms of the 80 ms flash have gone by before the kill.
    enemy.update(30)

    pool.spawnFrom(enemy)
    const [sprite] = playing(corpseSprites)
    expect(sprite.tint).toBe(HIT_FLASH_TINT)

    pool.update(49)
    expect(sprite.tint).toBe(HIT_FLASH_TINT)
    pool.update(1)
    expect(sprite.tint).toBe(ENEMY_TRAITS.swarmer.look.tint)
  })

  it("clears the flash to no tint for a plain type", () => {
    const { pool, corpseSprites } = buildPool()
    const enemy = makeEnemy(0, 0)
    enemy.applyDamage(1)

    pool.spawnFrom(enemy)
    const [sprite] = playing(corpseSprites)
    expect(sprite.tint).toBe(HIT_FLASH_TINT)
    pool.update(80)

    expect(sprite.tint).toBeNull()
  })

  it("shows the base tint at once when the enemy's flash was over", () => {
    const { pool, corpseSprites } = buildPool()
    const enemy = makeEnemy(0, 0, "swarmer")
    enemy.applyDamage(1)
    enemy.update(80)
    expect(enemy.hitFlashRemainingMs).toBeLessThanOrEqual(0)

    pool.spawnFrom(enemy)

    expect(playing(corpseSprites)[0].tint).toBe(ENEMY_TRAITS.swarmer.look.tint)
  })
})

describe("CorpsePool clip end and release", () => {
  it("releases the corpse when the death clip completes: inactive, invisible, tint cleared, scale reset", () => {
    const { pool, corpseSprites } = buildPool()
    pool.spawnFrom(makeEnemy(0, 0, "swarmer"))
    const [sprite] = playing(corpseSprites)

    completeDeath(sprite)

    expect(pool.countAlive()).toBe(0)
    expect(sprite.active).toBe(false)
    expect(sprite.visible).toBe(false)
    expect(sprite.tint).toBeNull()
    expect(sprite.scaleX).toBe(1)
    expect(sprite.scaleY).toBe(1)
  })

  it("ignores the completion of any other clip", () => {
    const { pool, corpseSprites } = buildPool()
    pool.spawnFrom(makeEnemy(0, 0))
    const [sprite] = playing(corpseSprites)

    sprite.emit("animationcomplete", { key: ORC_TEXTURES.walkFront })

    expect(pool.countAlive()).toBe(1)
    expect(sprite.visible).toBe(true)
  })

  it("follows countAlive through spawns and clip ends", () => {
    const { pool, corpseSprites } = buildPool()
    pool.spawnFrom(makeEnemy(0, 0))
    pool.spawnFrom(makeEnemy(10, 0))
    pool.spawnFrom(makeEnemy(20, 0))
    expect(pool.countAlive()).toBe(3)

    completeDeath(playing(corpseSprites)[1])

    expect(pool.countAlive()).toBe(2)
  })

  it("does not throw on release when the sprite's animations are gone (scene shutdown)", () => {
    const { pool, corpseSprites } = buildPool()
    pool.spawnFrom(makeEnemy(0, 0))
    const [sprite] = playing(corpseSprites)
    sprite.anims = undefined

    expect(() => pool.clearAll()).not.toThrow()
    expect(sprite.visible).toBe(false)
  })

  it("clearAll releases every corpse", () => {
    const { pool, corpseSprites } = buildPool()
    for (let index = 0; index < 5; index++) pool.spawnFrom(makeEnemy(index, 0))

    pool.clearAll()

    expect(pool.countAlive()).toBe(0)
    expect(playing(corpseSprites)).toHaveLength(0)
    expect(corpseSprites.every((sprite) => !sprite.visible)).toBe(true)
  })

  it("re-uses a released corpse for the next kill", () => {
    const { pool, corpseSprites } = buildPool()
    pool.spawnFrom(makeEnemy(0, 0))
    const [first] = playing(corpseSprites)
    completeDeath(first)

    pool.spawnFrom(makeEnemy(300, 200))

    expect(playing(corpseSprites)).toEqual([first])
    expect(first.x).toBe(300)
    expect(first.y).toBe(200)
  })
})

describe("CorpsePool size (Principle V)", () => {
  it("has the agreed defaults", () => {
    expect(CORPSE_CAP).toBe(1_024)
    expect(CORPSE_POOL_INITIAL).toBe(32)
  })

  it("builds CORPSE_POOL_INITIAL corpses at the start, hidden, at CORPSE_DEPTH", () => {
    const { scene, corpseSprites } = buildPool()

    expect(scene.add.sprite).toHaveBeenCalledTimes(CORPSE_POOL_INITIAL)
    expect(corpseSprites.every((sprite) => !sprite.visible && !sprite.active)).toBe(true)
    expect(corpseSprites.every((sprite) => sprite.depth === CORPSE_DEPTH)).toBe(true)
  })

  it("grows by POOL_GROWTH_CHUNK up to the capacity", () => {
    const capacity = CORPSE_POOL_INITIAL + POOL_GROWTH_CHUNK + 6
    const { pool, scene } = buildPool(capacity)

    for (let kill = 0; kill < CORPSE_POOL_INITIAL; kill++) pool.spawnFrom(makeEnemy(kill, 0))
    expect(scene.add.sprite).toHaveBeenCalledTimes(CORPSE_POOL_INITIAL)

    pool.spawnFrom(makeEnemy(0, 0))
    expect(scene.add.sprite).toHaveBeenCalledTimes(CORPSE_POOL_INITIAL + POOL_GROWTH_CHUNK)

    // Fill the first chunk; the next kill grows by the 6 left under the capacity.
    for (let kill = 1; kill < POOL_GROWTH_CHUNK; kill++) pool.spawnFrom(makeEnemy(kill, 0))
    expect(scene.add.sprite).toHaveBeenCalledTimes(CORPSE_POOL_INITIAL + POOL_GROWTH_CHUNK)
    pool.spawnFrom(makeEnemy(0, 0))
    expect(scene.add.sprite).toHaveBeenCalledTimes(capacity)

    while (pool.countAlive() < capacity) pool.spawnFrom(makeEnemy(0, 0))
    pool.spawnFrom(makeEnemy(0, 0))
    expect(scene.add.sprite).toHaveBeenCalledTimes(capacity)
    expect(pool.countAlive()).toBe(capacity)
  })

  it("at the cap restarts the oldest corpse at the new position and never fails", () => {
    const { pool, scene, corpseSprites } = buildPool(3, 3)
    pool.spawnFrom(makeEnemy(1, 0))
    pool.spawnFrom(makeEnemy(2, 0))
    pool.spawnFrom(makeEnemy(3, 0))
    const [oldest, second, third] = corpseSprites
    const playsBefore = oldest.play.mock.calls.length

    pool.spawnFrom(makeEnemy(400, -80))

    expect(scene.add.sprite).toHaveBeenCalledTimes(3)
    expect(pool.countAlive()).toBe(3)
    expect(oldest.x).toBe(400)
    expect(oldest.y).toBe(-80)
    expect(oldest.play).toHaveBeenCalledTimes(playsBefore + 1)
    expect(oldest.play).toHaveBeenLastCalledWith(ORC_TEXTURES.death)
    expect(second.x).toBe(2)
    expect(third.x).toBe(3)

    // The restarted corpse is now the newest: the next one at the cap takes the second.
    pool.spawnFrom(makeEnemy(500, 0))
    expect(second.x).toBe(500)
    expect(oldest.x).toBe(400)
  })

  it("picks the oldest by serial, not by slot", () => {
    const { pool, corpseSprites } = buildPool(2, 2)
    pool.spawnFrom(makeEnemy(1, 0))
    pool.spawnFrom(makeEnemy(2, 0))
    const [slotZero, slotOne] = corpseSprites
    // Slot 0 ends; the next kill takes slot 0 again, so slot 1 is now the oldest.
    completeDeath(slotZero)
    pool.spawnFrom(makeEnemy(3, 0))
    expect(slotZero.x).toBe(3)

    pool.spawnFrom(makeEnemy(4, 0))

    expect(slotOne.x).toBe(4)
    expect(slotZero.x).toBe(3)
  })

  it("builds nothing per kill once a corpse is free, and nothing at the cap", () => {
    const { pool, scene } = buildPool(4, 4)
    for (let kill = 0; kill < 50; kill++) pool.spawnFrom(makeEnemy(kill, 0))

    expect(scene.add.sprite).toHaveBeenCalledTimes(4)
  })

  it("registers the animationcomplete handler once per corpse at build time", () => {
    const { pool, corpseSprites } = buildPool(4, 4)
    const registrations = () =>
      corpseSprites.reduce(
        (total, sprite) =>
          total +
          sprite.on.mock.calls.filter(([event]) => event === "animationcomplete").length +
          sprite.once.mock.calls.length,
        0
      )
    expect(registrations()).toBe(4)

    for (let kill = 0; kill < 20; kill++) {
      pool.spawnFrom(makeEnemy(kill, 0))
      if (kill % 3 === 0) completeDeath(corpseSprites[kill % 4])
    }

    expect(registrations()).toBe(4)
  })
})
