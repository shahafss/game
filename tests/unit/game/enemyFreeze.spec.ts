import { describe, expect, it, vi } from "vitest"
import { Enemy } from "@/game/entities/Enemy"
import { FREEZE_DURATION_MS, ICY_TINT } from "@/game/entities/HitListener"
import type { HitListener } from "@/game/entities/HitListener"
import { ENEMY_TRAITS } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import type * as Phaser from "phaser"

// Feature 011 T012 (research R4): a frozen enemy stands still, never swings, hurts nobody, shows
// an icy tint through the hit flash and thaws after 1.5 s of game time. The Phaser sprite and
// body are mocked the way GearDropSystem.spec mocks its scene.

const HIT_FLASH_TINT = 0xff4030
const HIT_FLASH_MS = 80
const FRAME_MS = 16
const FAR = 400
const NEAR = 20

const makeEnemy = (archetypeId: EnemyArchetype = "grunt") => {
  const body = {
    enable: false,
    setVelocity: vi.fn(),
    setCircle: vi.fn(),
    setAllowGravity: vi.fn(),
    setCollideWorldBounds: vi.fn(),
  }
  const sprite = {
    x: 0,
    y: 0,
    body,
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
  }
  const scene = { physics: { add: { sprite: vi.fn(() => sprite) } } }
  const enemy = new Enemy(scene as unknown as Phaser.Scene)
  enemy.spawn({
    archetypeId,
    x: 0,
    y: 0,
    hp: 100,
    damage: 5,
    moveSpeed: 80,
    xpValue: 1,
    goldValue: 1,
  })
  return { enemy, sprite, body }
}

const lastTint = (sprite: { setTint: ReturnType<typeof vi.fn> }): number | undefined =>
  sprite.setTint.mock.calls.at(-1)?.[0]

describe("Enemy freeze", () => {
  it("has zero velocity, plays no new animation and does not enter the attack state", () => {
    const { enemy, sprite, body } = makeEnemy()
    enemy.freeze()
    body.setVelocity.mockClear()
    sprite.play.mockClear()

    enemy.trackTarget(NEAR, 0)

    expect(enemy.isFrozen).toBe(true)
    expect(body.setVelocity).toHaveBeenLastCalledWith(0, 0)
    expect(sprite.play).not.toHaveBeenCalled()
    expect(enemy.hasDealtDamageThisCycle).toBe(false)
  })

  it("does not walk toward the target while frozen, and walks again once thawed", () => {
    const { enemy, body } = makeEnemy()
    enemy.freeze()

    enemy.trackTarget(FAR, 0)
    expect(body.setVelocity).toHaveBeenLastCalledWith(0, 0)

    enemy.update(FREEZE_DURATION_MS)
    enemy.trackTarget(FAR, 0)
    expect(body.setVelocity).toHaveBeenLastCalledWith(80, 0)
  })

  it("thaws after 1.5 s of game time and not before", () => {
    const { enemy } = makeEnemy()
    enemy.freeze()

    enemy.update(FREEZE_DURATION_MS - FRAME_MS)
    expect(enemy.isFrozen).toBe(true)
    enemy.update(FRAME_MS)
    expect(enemy.isFrozen).toBe(false)
  })

  it("does not count down when the game does not advance (paused)", () => {
    const { enemy } = makeEnemy()
    enemy.freeze()

    enemy.update(0)

    expect(enemy.isFrozen).toBe(true)
  })

  it("extends a freeze to 1.5 s from the last freezing hit, never longer", () => {
    const { enemy } = makeEnemy()
    enemy.freeze()
    enemy.update(1000)
    enemy.freeze()

    enemy.update(FREEZE_DURATION_MS - FRAME_MS)
    expect(enemy.isFrozen).toBe(true)
    enemy.update(FRAME_MS)
    expect(enemy.isFrozen).toBe(false)
  })

  it("pauses the animation on freeze and resumes it on thaw", () => {
    const { enemy, sprite } = makeEnemy()

    enemy.freeze()
    expect(sprite.anims.pause).toHaveBeenCalledTimes(1)
    enemy.freeze()
    expect(sprite.anims.pause).toHaveBeenCalledTimes(1)

    enemy.update(FREEZE_DURATION_MS)
    expect(sprite.anims.resume).toHaveBeenCalledTimes(1)
  })

  it("shows the icy tint, keeps it after the hit flash, and clears it on thaw", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.freeze()
    expect(lastTint(sprite)).toBe(ICY_TINT)

    enemy.applyDamage(1)
    expect(lastTint(sprite)).toBe(HIT_FLASH_TINT)
    sprite.clearTint.mockClear()
    enemy.update(HIT_FLASH_MS)
    expect(sprite.clearTint).not.toHaveBeenCalled()
    expect(lastTint(sprite)).toBe(ICY_TINT)

    enemy.update(FREEZE_DURATION_MS)
    expect(sprite.clearTint).toHaveBeenCalled()
  })

  it("clears the freeze, the tint and the paused animation on reset()", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.freeze()
    sprite.clearTint.mockClear()

    enemy.reset()

    expect(enemy.isFrozen).toBe(false)
    expect(sprite.clearTint).toHaveBeenCalled()
    expect(sprite.anims.resume).toHaveBeenCalled()
  })

  it("clears the freeze when the enemy dies", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.freeze()

    enemy.die(() => undefined)

    expect(enemy.isFrozen).toBe(false)
    expect(sprite.anims.resume).toHaveBeenCalled()
  })

  it("does not freeze a dead enemy", () => {
    const { enemy } = makeEnemy()
    enemy.applyDamage(1000)

    enemy.freeze()

    expect(enemy.isFrozen).toBe(false)
  })
})

describe("Enemy hit listener", () => {
  it("is called with the damage actually dealt, capped at the hp left", () => {
    const { enemy } = makeEnemy()
    const listener: HitListener = vi.fn()
    enemy.setHitListener(listener)

    enemy.applyDamage(30)
    enemy.applyDamage(500)

    expect(listener).toHaveBeenNthCalledWith(1, enemy, 30)
    expect(listener).toHaveBeenNthCalledWith(2, enemy, 70)
  })

  it("is not called for a hit on a dead enemy", () => {
    const { enemy } = makeEnemy()
    const listener: HitListener = vi.fn()
    enemy.setHitListener(listener)
    enemy.applyDamage(1000)
    ;(listener as ReturnType<typeof vi.fn>).mockClear()

    enemy.die(() => undefined)
    enemy.applyDamage(5)

    expect(listener).not.toHaveBeenCalled()
  })
})

// Feature 016 T007 (plan review W2): an enemy no longer clears its tint at the end of a hit flash
// or a freeze; it restores its base tint (`clearTint` only for a type without one). The tests
// above keep asserting `clearTint` for the plain grunt, whose base tint is null.
describe("Enemy freeze with a base tint (feature 016)", () => {
  it("shows the type's tint after a thaw instead of clearing it", () => {
    const { enemy, sprite } = makeEnemy("shaman")
    enemy.freeze()
    expect(lastTint(sprite)).toBe(ICY_TINT)
    sprite.clearTint.mockClear()
    enemy.update(FREEZE_DURATION_MS)
    expect(sprite.clearTint).not.toHaveBeenCalled()
    expect(lastTint(sprite)).toBe(ENEMY_TRAITS.shaman.look.tint)
  })

  it("shows the type's tint after a hit flash when not frozen", () => {
    const { enemy, sprite } = makeEnemy("splitter")
    enemy.applyDamage(1)
    enemy.update(HIT_FLASH_MS)
    expect(lastTint(sprite)).toBe(ENEMY_TRAITS.splitter.look.tint)
    expect(sprite.clearTint).not.toHaveBeenCalled()
  })
})
