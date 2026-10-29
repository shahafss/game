import { describe, expect, it, vi } from "vitest"
import { Enemy } from "@/game/entities/Enemy"
import { ATTACK_EXIT_MARGIN_PX, STOP_DISTANCE } from "@/data/crowd.config"
import { composeEnemyVelocity, heroKeepOutDistance } from "@/data/crowdSeparation.rules"
import type * as Phaser from "phaser"

// Feature 015 T024 (research R10, plan review C1): the enemy's velocity comes from
// composeEnemyVelocity in walk and in attack; frozen and knocked-back enemies ignore separation.

const SPEED = 80

const makeEnemy = (startX: number) => {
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
    x: startX,
    y: 0,
    hp: 100,
    damage: 5,
    moveSpeed: SPEED,
    xpValue: 1,
    goldValue: 1,
  })
  sprite.play.mockClear()
  return { enemy, sprite, body }
}

const lastVelocity = (body: { setVelocity: ReturnType<typeof vi.fn> }) =>
  body.setVelocity.mock.calls.at(-1) as [number, number]

const expectedVelocity = (
  dx: number,
  dy: number,
  sepX: number,
  sepY: number,
  inAttack: boolean
) => {
  const out = { vx: 0, vy: 0, inAttack: false }
  composeEnemyVelocity(dx, dy, dx * dx + dy * dy, SPEED, sepX, sepY, inAttack, out)
  return out
}

describe("Enemy.trackTarget with separation", () => {
  it("walks at chase velocity plus the push", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.trackTarget(0, 0, 7, -3)
    const expected = expectedVelocity(-200, 0, 7, -3, false)
    expect(lastVelocity(body)).toEqual([expected.vx, expected.vy])
    expect(expected.vx).toBeCloseTo(-SPEED + 7, 5)
  })

  it("gives an attacker the push and no chase", () => {
    const { enemy, body, sprite } = makeEnemy(STOP_DISTANCE - 8)
    enemy.trackTarget(0, 0, 5, 6)
    expect(lastVelocity(body)).toEqual([5, 6])
    expect(sprite.play).toHaveBeenCalledWith("orc_attack_left", true)
  })

  it("keeps attacking while a pushed attacker stays within STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX", () => {
    const { enemy, body, sprite } = makeEnemy(STOP_DISTANCE - 8)
    enemy.trackTarget(0, 0, 0, 0)
    sprite.play.mockClear()

    sprite.x = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX - 1
    enemy.trackTarget(0, 0, 4, 0)
    expect(sprite.play).not.toHaveBeenCalled()
    expect(lastVelocity(body)).toEqual([4, 0])

    sprite.x = STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX + 1
    enemy.trackTarget(0, 0, 0, 0)
    expect(sprite.play).toHaveBeenCalledWith("orc_walk_left", true)
    expect(lastVelocity(body)[0]).toBeLessThan(0)
  })

  it("ignores separation while frozen", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.freeze()
    enemy.trackTarget(0, 0, 50, 50)
    expect(lastVelocity(body)).toEqual([0, 0])
  })

  it("ignores separation during a knockback", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.applyKnockback(1, 0, 24)
    enemy.trackTarget(0, 0, 50, 50)
    expect(lastVelocity(body)).toEqual([0, 0])
  })

  it("adds the push to a rush charge too", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.startCharge(0, 1)
    enemy.trackTarget(0, 0, 9, 0)
    expect(lastVelocity(body)).toEqual([9, SPEED])
  })

  it("defaults to no push", () => {
    const { enemy, body } = makeEnemy(200)
    enemy.trackTarget(0, 0)
    expect(lastVelocity(body)).toEqual([-SPEED, 0])
  })
})

describe("Enemy.trackTarget keeps the hero an immovable body (T038)", () => {
  const FRAME_SECONDS = 1 / 60
  const RING = heroKeepOutDistance(18)

  it("walk: a push toward the hero stops at the ring", () => {
    const { enemy, body } = makeEnemy(RING)
    // The enemy sits on the ring; a strong inward push must not move it further in.
    enemy.trackTarget(0, 0, -500, 0, FRAME_SECONDS)
    const [vx] = lastVelocity(body)
    expect(vx).toBeGreaterThanOrEqual(-1e-9)
  })

  it("walk: an enemy further out may close in only up to the ring this frame", () => {
    const { enemy, body } = makeEnemy(RING + 1)
    enemy.trackTarget(0, 0, -500, 0, FRAME_SECONDS)
    const [vx] = lastVelocity(body)
    expect(vx * FRAME_SECONDS).toBeGreaterThanOrEqual(-1 - 1e-9)
  })

  it("charge: a rush on the hero stops at the ring", () => {
    const { enemy, body } = makeEnemy(RING)
    enemy.startCharge(-1, 0)
    enemy.trackTarget(0, 0, 0, 0, FRAME_SECONDS)
    const [vx] = lastVelocity(body)
    expect(vx).toBeGreaterThanOrEqual(-1e-9)
  })

  it("without dtSeconds nothing is clamped", () => {
    const { enemy, body } = makeEnemy(RING)
    enemy.trackTarget(0, 0, -500, 0)
    expect(lastVelocity(body)[0]).toBeLessThan(0)
  })
})

describe("Enemy physics body (T038)", () => {
  it("centres the circle in the 480 px frame: radius 216, offset 24", () => {
    const { body } = makeEnemy(0)
    expect(body.setCircle).toHaveBeenCalledWith(216, 24, 24)
  })
})
