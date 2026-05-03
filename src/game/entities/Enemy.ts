import * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { EnemyArchetype } from "@/data/waves.config"

export const ENEMY_TEXTURE_ORC = "enemy_orc_green"
const ENEMY_SIZE = 40
const ENEMY_RADIUS = ENEMY_SIZE / 2

/**
 * Paints the Green Orc placeholder texture once. We deliberately bake
 * the silhouette into a texture rather than using a per-entity Container
 * so 300+ enemies only pay a single-draw-call cost via physics groups.
 *
 * The shape reads as: head (flesh green) + tusked body + leather belt,
 * enough to distinguish from the player warrior at a glance.
 */
export const ensureOrcTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(ENEMY_TEXTURE_ORC)) return
  const g = scene.make.graphics({ x: 0, y: 0 }, false)

  const cx = ENEMY_RADIUS

  g.fillStyle(0x3e5a25, 1)
  g.fillCircle(cx, 24, 14)

  g.fillStyle(0x4e6b2c, 1)
  g.fillCircle(cx, 12, 9)

  g.fillStyle(0x1a2210, 1)
  g.fillCircle(cx - 3, 11, 1.6)
  g.fillCircle(cx + 3, 11, 1.6)

  g.fillStyle(0xe8dfbc, 1)
  g.fillRect(cx - 3, 15, 1.5, 2.5)
  g.fillRect(cx + 1.5, 15, 1.5, 2.5)

  g.fillStyle(0x2a1a0c, 1)
  g.fillRect(cx - 12, 23, 24, 3)

  g.lineStyle(1, 0x0f1707, 0.9)
  g.strokeCircle(cx, 24, 14)
  g.strokeCircle(cx, 12, 9)

  g.generateTexture(ENEMY_TEXTURE_ORC, ENEMY_SIZE, ENEMY_SIZE)
  g.destroy()
}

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
 * A pooled Green Orc. The Sprite's arcade body chases the player via
 * `trackTarget()` invoked by the scene's update loop. Damage application
 * flashes red via tint. Death returns the instance to the pool and
 * leaves particle burst-ing to the scene.
 */
export class Enemy implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite
  alive = false
  hp = 0
  maxHp = 0
  damage = 0
  moveSpeed = 0
  xpValue = 0
  goldValue = 0
  /** True when this enemy was spawned as an Elite archetype. Used by RunScene
   *  to determine drop chances on kill. Reset to false in spawn(). */
  isElite = false
  /** Set by SpawnDirector after spawn(); null on fresh construction. Used for mid-run serialization. */
  archetypeId: EnemyArchetype | null = null

  private hitFlashTimer = 0

  constructor(scene: Phaser.Scene) {
    ensureOrcTexture(scene)
    const sprite = scene.physics.add.sprite(0, 0, ENEMY_TEXTURE_ORC)
    sprite.setDepth(6)
    sprite.setActive(false)
    sprite.setVisible(false)
    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.setCircle(ENEMY_RADIUS - 2, 2, 2)
    body.setAllowGravity(false)
    body.setCollideWorldBounds(false)
    body.enable = false
    sprite.setDataEnabled()
    sprite.setData("entity", this)
    this.sprite = sprite
  }

  /**
   * Activate and configure this Orc for combat. This method owns the
   * complete initialization contract — any code calling spawn() can
   * trust that the entity is fully alive and ready, without depending on
   * ObjectPool internals.
   */
  spawn(opts: EnemySpawnOptions): void {
    this.alive = true
    this.hp = opts.hp
    this.maxHp = opts.hp
    this.damage = opts.damage
    this.moveSpeed = opts.moveSpeed
    this.xpValue = opts.xpValue
    this.goldValue = opts.goldValue
    this.isElite = false
    this.archetypeId = null
    this.hitFlashTimer = 0

    const sprite = this.sprite
    sprite.setPosition(opts.x, opts.y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.clearTint()
    sprite.setScale(1)

    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.enable = true
  }

  /**
   * Accelerate directly toward the target (no pathfinding — intentional
   * for bullet-heaven feel). The squared-distance check cheaply avoids a
   * sqrt when the target is right on top of the enemy.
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
  }

  /**
   * Applies incoming damage and turns on a brief red tint. Returns true
   * when the hit is lethal so the scene can trigger particle burst +
   * pool release without re-checking hp externally.
   */
  applyDamage(amount: number): boolean {
    if (!this.alive) return false
    this.hp -= amount
    this.sprite.setTint(0xff4030)
    this.hitFlashTimer = 80
    return this.hp <= 0
  }

  update(deltaMs: number): void {
    if (!this.alive) return
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= deltaMs
      if (this.hitFlashTimer <= 0) this.sprite.clearTint()
    }
  }

  reset(): void {
    this.alive = false
    const sprite = this.sprite
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.clearTint()
    // Physics world may already be shut down (Phaser tears down bodies before
    // our shutdown() callback runs), so guard before touching the body.
    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined
    if (body) {
      body.enable = false
      body.setVelocity(0, 0)
    }
    this.hp = 0
    this.maxHp = 0
    this.archetypeId = null
    this.hitFlashTimer = 0
  }
}
