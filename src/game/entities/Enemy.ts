import * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"

const ENEMY_SIZE = 40
const ENEMY_RADIUS = ENEMY_SIZE / 2
const ORC_FRAME_SIZE = 480
const ORC_SCALE = ENEMY_SIZE / ORC_FRAME_SIZE

// Physics circle expressed in pre-scale (480 px frame) coordinates.
// World radius = PHYSICS_RADIUS * ORC_SCALE = ENEMY_RADIUS - 2 = 18 px.
const PHYSICS_RADIUS = (ENEMY_RADIUS - 2) * (ORC_FRAME_SIZE / ENEMY_SIZE)

// Offset is in world pixels — Phaser Arcade adds it after scaling the sprite.
const PHYSICS_OFFSET = 2

// Distance² threshold below which the enemy switches to its attack animation.
const ATTACK_RANGE_SQ = (ENEMY_SIZE * 2) ** 2

// ─── Texture / animation keys ─────────────────────────────────────────────────
// Exported so RunScene can reference the same keys when loading spritesheets and
// registering animations. Adding a new enemy type is as simple as providing a
// parallel set of keys with a different prefix.
export const ORC_TEXTURES = {
  walkFront: "orc_walk_front",
  walkBack: "orc_walk_back",
  walkLeft: "orc_walk_left",
  walkRight: "orc_walk_right",
  attackFront: "orc_attack_front",
  attackBack: "orc_attack_back",
  attackLeft: "orc_attack_left",
  attackRight: "orc_attack_right",
  death: "orc_death",
} as const

export interface EnemySpawnOptions {
  x: number
  y: number
  hp: number
  damage: number
  moveSpeed: number
  xpValue: number
  goldValue: number
}

/**
 * A pooled Orc entity driven by Phaser sprite-sheet animations.
 *
 * Direction is determined each frame inside `trackTarget()` and the animation
 * key is only changed when direction or combat-state changes — never per-frame.
 *
 * On lethal damage the scene calls `die()`. The physics body is disabled
 * immediately so the entity stops blocking projectiles and player, but the
 * sprite stays visible and plays `orc_death`. The provided callback fires after
 * the animation completes, at which point the scene releases to the pool.
 */
export class Enemy implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite
  alive = false
  /** True while the death animation is playing (alive is already false). */
  isDying = false
  hp = 0
  maxHp = 0
  damage = 0
  moveSpeed = 0
  xpValue = 0
  goldValue = 0
  isElite = false

  private hitFlashTimer = 0
  private currentAnimKey: string | null = null
  private deathCleanup: (() => void) | null = null

  constructor(scene: Phaser.Scene) {
    // Frame 0 is explicit so Phaser uses the first spritesheet cell immediately,
    // never flashing the full 480 px source image while scale is applied.
    const sprite = scene.physics.add.sprite(0, 0, ORC_TEXTURES.walkFront, 0)
    sprite.setScale(ORC_SCALE)
    sprite.setDepth(6)
    sprite.setActive(false)
    sprite.setVisible(false)

    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.setCircle(PHYSICS_RADIUS, PHYSICS_OFFSET, PHYSICS_OFFSET)
    body.setAllowGravity(false)
    body.setCollideWorldBounds(false)
    body.enable = false

    sprite.setDataEnabled()
    sprite.setData("entity", this)
    this.sprite = sprite
  }

  /**
   * Activate and configure this Orc for combat. Owns the complete
   * initialisation contract — callers can trust the entity is fully ready.
   */
  spawn(opts: EnemySpawnOptions): void {
    this.alive = true
    this.isDying = false
    this.hp = opts.hp
    this.maxHp = opts.hp
    this.damage = opts.damage
    this.moveSpeed = opts.moveSpeed
    this.xpValue = opts.xpValue
    this.goldValue = opts.goldValue
    this.isElite = false
    this.hitFlashTimer = 0
    this.currentAnimKey = ORC_TEXTURES.walkFront

    const sprite = this.sprite
    sprite.setPosition(opts.x, opts.y)
    sprite.setActive(true)
    sprite.setVisible(true)
    // Always restore the base scale — elite/boss paths may have overridden it.
    sprite.setScale(ORC_SCALE)
    sprite.clearTint()
    sprite.setAlpha(1)
    sprite.play(ORC_TEXTURES.walkFront)

    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.enable = true
  }

  /**
   * Accelerate toward the target and update the directional walk/attack
   * animation. Animation is only changed when the key differs from the last
   * frame — never called on dying or dead entities.
   */
  trackTarget(targetX: number, targetY: number): void {
    if (!this.alive) return
    const sprite = this.sprite
    const dx = targetX - sprite.x
    const dy = targetY - sprite.y
    const distSq = dx * dx + dy * dy
    const body = sprite.body as Phaser.Physics.Arcade.Body
    if (distSq < 1) {
      body.setVelocity(0, 0)
      return
    }
    const invLen = 1 / Math.sqrt(distSq)
    body.setVelocity(dx * invLen * this.moveSpeed, dy * invLen * this.moveSpeed)

    const dir =
      Math.abs(dx) > Math.abs(dy)
        ? dx > 0
          ? "right"
          : "left"
        : dy > 0
          ? "front"
          : "back"
    const state = distSq <= ATTACK_RANGE_SQ ? "attack" : "walk"
    const animKey = `orc_${state}_${dir}`

    if (animKey !== this.currentAnimKey) {
      this.currentAnimKey = animKey
      sprite.play(animKey, true)
    }
  }

  /**
   * Apply incoming damage. Returns true when hit is lethal so the scene can
   * call `die()` without re-checking hp externally.
   */
  applyDamage(amount: number): boolean {
    if (!this.alive) return false
    this.hp -= amount
    this.sprite.setTint(0xff4030)
    this.hitFlashTimer = 80
    return this.hp <= 0
  }

  /**
   * Transition to the dying state. The physics body is disabled immediately
   * so the entity no longer participates in combat. The death animation plays
   * to completion, then `onComplete` is invoked so the scene can release this
   * instance back to the pool.
   */
  die(onComplete: () => void): void {
    this.alive = false
    this.isDying = true

    const body = this.sprite.body as Phaser.Physics.Arcade.Body | undefined
    if (body) {
      body.enable = false
      body.setVelocity(0, 0)
    }

    this.currentAnimKey = ORC_TEXTURES.death
    this.sprite.play(ORC_TEXTURES.death)

    const handler = (anim: Phaser.Animations.Animation) => {
      if (anim.key !== ORC_TEXTURES.death) return
      this.deathCleanup = null
      onComplete()
    }
    this.deathCleanup = () => this.sprite.off("animationcomplete", handler)
    this.sprite.once("animationcomplete", handler)
  }

  update(deltaMs: number): void {
    if (!this.alive && !this.isDying) return
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= deltaMs
      if (this.hitFlashTimer <= 0) this.sprite.clearTint()
    }
  }

  reset(): void {
    this.alive = false
    this.isDying = false
    this.deathCleanup?.()
    this.deathCleanup = null
    this.currentAnimKey = null

    const sprite = this.sprite
    sprite.anims.stop()
    sprite.setScale(ORC_SCALE)
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.clearTint()
    sprite.setAlpha(1)

    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined
    if (body) {
      body.enable = false
      body.setVelocity(0, 0)
    }
    this.hp = 0
    this.maxHp = 0
    this.hitFlashTimer = 0
  }
}
