import { describe, expect, it, vi } from "vitest"
import { Enemy } from "@/game/entities/Enemy"
import {
  BASIC_ATTACK_CONFIG,
  SWORD_KNOCKBACK_DISTANCE_PX,
  SWORD_KNOCKBACK_DURATION_MS,
} from "@/data/basicAttack.config"
import type * as Phaser from "phaser"

// Feature 014 T021: a sword hit slides the enemy straight away from the hero over a short game-time
// window; during it the enemy neither chases nor attacks. The Phaser sprite and body are mocked.

const FRAME_MS = 16

const makeEnemy = () => {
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
    archetypeId: "grunt",
    x: 100,
    y: 0,
    hp: 100,
    damage: 5,
    moveSpeed: 80,
    xpValue: 1,
    goldValue: 1,
  })
  return { enemy, sprite, body }
}

const run = (enemy: Enemy, totalMs: number): void => {
  for (let elapsed = 0; elapsed < totalMs; elapsed += FRAME_MS) enemy.update(FRAME_MS)
}

describe("sword knockback config", () => {
  it("names the distance and duration and uses the distance as the sword knockback", () => {
    expect(SWORD_KNOCKBACK_DISTANCE_PX).toBe(24)
    expect(SWORD_KNOCKBACK_DURATION_MS).toBe(120)
    expect(BASIC_ATTACK_CONFIG.sword.knockback).toBe(24)
  })
  it("never pushes with the fist or the ranged weapons", () => {
    expect(BASIC_ATTACK_CONFIG.none.knockback).toBe(0)
    expect(BASIC_ATTACK_CONFIG.bow.knockback).toBe(0)
    expect(BASIC_ATTACK_CONFIG.staff.knockback).toBe(0)
  })
})

describe("Enemy knockback", () => {
  it("ends about 24 px further from the hero after 120 ms, then resumes chasing", () => {
    const { enemy, sprite, body } = makeEnemy()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    run(enemy, SWORD_KNOCKBACK_DURATION_MS)
    expect(sprite.x).toBeCloseTo(100 + SWORD_KNOCKBACK_DISTANCE_PX, 5)
    expect(sprite.y).toBeCloseTo(0, 5)

    body.setVelocity.mockClear()
    enemy.trackTarget(0, 0)
    const [vx] = body.setVelocity.mock.calls.at(-1) as [number, number]
    expect(vx).toBeLessThan(0)
  })

  it("does not chase or attack while pushed back", () => {
    const { enemy, sprite, body } = makeEnemy()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    body.setVelocity.mockClear()
    sprite.play.mockClear()
    enemy.trackTarget(0, 0)
    expect(body.setVelocity).toHaveBeenLastCalledWith(0, 0)
    expect(sprite.play).not.toHaveBeenCalled()
    expect(enemy.attackDamageActive).toBe(false)
  })

  it("moves 0 px for a fist hit (distance 0)", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.applyKnockback(1, 0, BASIC_ATTACK_CONFIG.none.knockback)
    run(enemy, 200)
    expect(sprite.x).toBe(100)
  })

  it("does not move a frozen enemy", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.freeze()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    run(enemy, 100)
    expect(sprite.x).toBe(100)
  })

  it("stops a push in progress when the enemy gets frozen", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    run(enemy, 48)
    const xWhenFrozen = sprite.x
    enemy.freeze()
    run(enemy, 100)
    expect(sprite.x).toBe(xWhenFrozen)
  })

  it("runs on game delta: no delta, no movement; the push needs 120 ms of updates", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    enemy.update(0)
    expect(sprite.x).toBe(100)
    enemy.update(60)
    expect(sprite.x).toBeCloseTo(112, 5)
    enemy.update(1000)
    expect(sprite.x).toBeCloseTo(124, 5)
  })

  it("restarts on a new hit", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    enemy.update(60)
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    enemy.update(1000)
    expect(sprite.x).toBeCloseTo(100 + 12 + 24, 5)
  })

  it("pushes along the exact direction away from the hero", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.applyKnockback(3, 4, SWORD_KNOCKBACK_DISTANCE_PX)
    run(enemy, SWORD_KNOCKBACK_DURATION_MS)
    expect(sprite.x).toBeCloseTo(100 + 24 * 0.6, 5)
    expect(sprite.y).toBeCloseTo(24 * 0.8, 5)
  })

  it("clears the push when recycled", () => {
    const { enemy, sprite } = makeEnemy()
    enemy.applyKnockback(1, 0, SWORD_KNOCKBACK_DISTANCE_PX)
    enemy.reset()
    enemy.spawn({
      archetypeId: "grunt", x: 50, y: 50, hp: 10, damage: 1, moveSpeed: 80, xpValue: 1, goldValue: 1,
    })
    run(enemy, 200)
    expect(sprite.x).toBe(50)
    expect(sprite.y).toBe(50)
  })
})
