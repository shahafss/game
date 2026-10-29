import { describe, expect, it, vi } from "vitest"
import { RunScene } from "@/game/scenes/RunScene"
import { Enemy } from "@/game/entities/Enemy"
import { STOP_DISTANCE } from "@/data/crowd.config"
import { createTouchWindowState, tickTouchWindow, TOUCH_HURT_COOLDOWN_MS } from "@/game/util/touchDamage"
import type * as Phaser from "phaser"

// T038 (re-review): damage by distance. An enemy holding the keep-out ring never overlaps the hero's
// body, so the attack state hurts the hero too. Both paths (distance and body overlap) run the one
// RunScene.onEnemyContact, which shares the touch window, the hurt cooldown and the per-swing flag.

const TOUCH_DAMAGE = 5
const ATTACK_FRAME_INDEX = 4

interface ContactProbe {
  touchWindow: ReturnType<typeof createTouchWindowState>
  victoryCollector: { isCollecting: boolean }
  debugInvulnerable: boolean
  playerHurtCooldownMs: number
  player: { takeDamage: ReturnType<typeof vi.fn>; container: { x: number; y: number } }
  emitHpNow: ReturnType<typeof vi.fn>
}

const makeProbe = (): ContactProbe => ({
  touchWindow: createTouchWindowState(),
  victoryCollector: { isCollecting: false },
  debugInvulnerable: false,
  playerHurtCooldownMs: 0,
  player: { takeDamage: vi.fn(), container: { x: 0, y: 0 } },
  emitHpNow: vi.fn(),
})

const contact = (probe: ContactProbe, enemy: Enemy): void => {
  ;(RunScene.prototype as unknown as { onEnemyContact: (enemy: Enemy) => void }).onEnemyContact.call(
    probe,
    enemy
  )
}

const makeEnemy = (startX: number) => {
  const body = {
    enable: false,
    setVelocity: vi.fn(),
    setCircle: vi.fn(),
    setAllowGravity: vi.fn(),
    setCollideWorldBounds: vi.fn(),
  }
  const handlers: Record<string, (...args: unknown[]) => void> = {}
  const sprite = {
    x: 0,
    y: 0,
    body,
    anims: { isPlaying: true, pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), currentAnim: { key: "" } },
    on: vi.fn((name: string, handler: (...args: unknown[]) => void) => {
      handlers[name] = handler
    }),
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
    damage: TOUCH_DAMAGE,
    moveSpeed: 80,
    xpValue: 1,
    goldValue: 1,
  })
  /** Puts the sprite on the axe frames of an attack animation. */
  const swingAxe = (): void => {
    sprite.anims.currentAnim = { key: "orc_attack_left" }
    handlers.animationupdate(null, { index: ATTACK_FRAME_INDEX })
  }
  return { enemy, swingAxe }
}

describe("distance-based damage (T038)", () => {
  it("a lone attacker at the stop distance hurts a still hero: touch and axe, at the normal rate", () => {
    const probe = makeProbe()
    const { enemy, swingAxe } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    expect(enemy.isAttacking).toBe(true)
    swingAxe()

    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2) // touch + axe
    expect(probe.playerHurtCooldownMs).toBeGreaterThan(0)

    // The axe lands once per swing; the touch window opens again after 400 ms.
    probe.playerHurtCooldownMs = 0
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(2)
    tickTouchWindow(probe.touchWindow, TOUCH_HURT_COOLDOWN_MS)
    contact(probe, enemy)
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(3)
    expect(probe.player.takeDamage).toHaveBeenLastCalledWith(TOUCH_DAMAGE)
  })

  it("a hero walking into an enemy outside the attack state is still hit on contact", () => {
    const probe = makeProbe()
    const { enemy } = makeEnemy(STOP_DISTANCE + 100)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    expect(enemy.isAttacking).toBe(false)

    contact(probe, enemy) // the body-overlap path
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(1)
    expect(probe.player.takeDamage).toHaveBeenCalledWith(TOUCH_DAMAGE)
  })

  it("does not hit twice in a frame when the enemy is both in range and overlapping", () => {
    const probe = makeProbe()
    const { enemy, swingAxe } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    swingAxe()

    contact(probe, enemy) // distance path
    const afterFirst = probe.player.takeDamage.mock.calls.length
    contact(probe, enemy) // overlap path, same frame
    expect(probe.player.takeDamage).toHaveBeenCalledTimes(afterFirst)
  })

  it("no damage while invulnerable (debug) or collecting the victory", () => {
    const probe = makeProbe()
    const { enemy } = makeEnemy(STOP_DISTANCE)
    enemy.trackTarget(0, 0, 0, 0, 1 / 60)
    probe.debugInvulnerable = true
    contact(probe, enemy)
    probe.debugInvulnerable = false
    probe.victoryCollector.isCollecting = true
    contact(probe, enemy)
    expect(probe.player.takeDamage).not.toHaveBeenCalled()
  })
})
