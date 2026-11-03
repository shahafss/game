import { describe, expect, it, vi } from "vitest"
import { Enemy } from "@/game/entities/Enemy"
import { STOP_DISTANCE } from "@/data/crowd.config"
import type { EnemyArchetype } from "@/data/enemies.config"
import type * as Phaser from "phaser"

// Feature 015 T043 (FR-027a): a blocked enemy holds its place. The Phaser sprite and body are mocked.

const SPEED = 60
const FAR = 400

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
    hp: 10,
    damage: 5,
    moveSpeed: SPEED,
    xpValue: 1,
    goldValue: 1,
  })
  return { enemy, body }
}

const lastVelocity = (body: { setVelocity: ReturnType<typeof vi.fn> }): [number, number] =>
  body.setVelocity.mock.calls.at(-1) as [number, number]

describe("Enemy hold", () => {
  it("does not chase while holding, but keeps the separation push", () => {
    const { enemy, body } = makeEnemy()
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, true)
    expect(enemy.isHolding).toBe(true)
    expect(lastVelocity(body)).toEqual([0, 0])

    enemy.trackTarget(FAR, 0, -4, 3, 1 / 60, true)
    const [vx, vy] = lastVelocity(body)
    expect(vx).toBeCloseTo(-4, 6)
    expect(vy).toBeCloseTo(3, 6)
  })

  it("chases at full speed when not holding, and walks on once the hold flag clears", () => {
    const { enemy, body } = makeEnemy()
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, true)
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, false)
    expect(enemy.isHolding).toBe(false)
    expect(lastVelocity(body)[0]).toBeCloseTo(SPEED, 6)
  })

  it("still enters the attack state within STOP_DISTANCE, and then is not holding", () => {
    const { enemy } = makeEnemy()
    enemy.trackTarget(STOP_DISTANCE - 1, 0, 0, 0, 1 / 60, true)
    expect(enemy.isAttacking).toBe(true)
    expect(enemy.isHolding).toBe(false)
  })

  it("never holds in a rush charge", () => {
    const { enemy, body } = makeEnemy("runner")
    enemy.startCharge(1, 0)
    enemy.trackTarget(0, -FAR, 0, 0, 1 / 60, true)
    expect(enemy.isHolding).toBe(false)
    expect(lastVelocity(body)[0]).toBeCloseTo(SPEED, 6)
  })

  it("never holds as a boss archetype", () => {
    const { enemy, body } = makeEnemy("boss")
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, true)
    expect(enemy.isHolding).toBe(false)
    expect(lastVelocity(body)[0]).toBeCloseTo(SPEED, 6)
  })

  it("is not holding while frozen or knocked back, and after a reset", () => {
    const { enemy } = makeEnemy()
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, true)
    expect(enemy.isHolding).toBe(true)
    enemy.freeze()
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, true)
    expect(enemy.isHolding).toBe(false)
    enemy.trackTarget(FAR, 0, 0, 0, 1 / 60, true)
    enemy.reset()
    expect(enemy.isHolding).toBe(false)
  })

  it("canHold is false for a boss archetype and during a rush charge", () => {
    expect(makeEnemy("grunt").enemy.canHold).toBe(true)
    expect(makeEnemy("boss").enemy.canHold).toBe(false)
    const { enemy } = makeEnemy("runner")
    enemy.startCharge(1, 0)
    expect(enemy.canHold).toBe(false)
  })
})
