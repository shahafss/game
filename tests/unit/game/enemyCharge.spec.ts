import { describe, expect, it, vi } from "vitest"
import { Enemy } from "@/game/entities/Enemy"
import { RUSH_CHARGE_MS } from "@/data/eventShapes.rules"
import type * as Phaser from "phaser"

// Feature 015 T022 (plan review W6): a rush enemy moves on a fixed heading for RUSH_CHARGE_MS, then
// chases like the others. The Phaser sprite and body are mocked.

const FRAME_MS = 16
const RUNNER_SPEED = 120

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
    archetypeId: "runner",
    x: 0,
    y: 0,
    hp: 10,
    damage: 5,
    moveSpeed: RUNNER_SPEED,
    xpValue: 1,
    goldValue: 1,
  })
  return { enemy, body }
}

describe("Enemy rush charge", () => {
  it("moves on the fixed heading for RUSH_CHARGE_MS whatever the hero does, then chases", () => {
    const { enemy, body } = makeEnemy()
    enemy.startCharge(1, 0)

    // The hero is straight above; the charge still goes right.
    for (let elapsed = 0; elapsed < RUSH_CHARGE_MS - FRAME_MS; elapsed += FRAME_MS) {
      enemy.trackTarget(0, -500)
      const [vx, vy] = body.setVelocity.mock.calls.at(-1) as [number, number]
      expect(vx).toBeCloseTo(RUNNER_SPEED, 5)
      expect(vy).toBeCloseTo(0, 5)
      enemy.update(FRAME_MS)
    }
    enemy.update(2 * FRAME_MS)
    expect(enemy.chargeRemainingMs).toBe(0)

    enemy.trackTarget(0, -500)
    const [chaseVx, chaseVy] = body.setVelocity.mock.calls.at(-1) as [number, number]
    expect(chaseVx).toBeCloseTo(0, 5)
    expect(chaseVy).toBeLessThan(0)
  })

  it("is cleared when the enemy is spawned again", () => {
    const { enemy } = makeEnemy()
    enemy.startCharge(1, 0)
    enemy.spawn({
      archetypeId: "grunt",
      x: 0,
      y: 0,
      hp: 10,
      damage: 1,
      moveSpeed: 50,
      xpValue: 1,
      goldValue: 1,
    })
    expect(enemy.chargeRemainingMs).toBe(0)
  })
})
