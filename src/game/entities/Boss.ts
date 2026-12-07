import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { HitListener } from "@/game/entities/HitListener"
import { WARD_MAX_SPARKS } from "@/data/activeSkills.config"

export const BOSS_TEXTURE = "enemy_boss"

const BOSS_BASE_SIZE = 48
const BOSS_SCALE = 2.5

/**
 * Procedural Boss texture — baked once, shared by all pool instances.
 * Crimson orc king: darker palette, crown spikes, glowing red eyes.
 * Rendered at BOSS_BASE_SIZE×BOSS_BASE_SIZE, then drawn at 2.5× scale in-scene.
 */
export const ensureBossTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(BOSS_TEXTURE)) return
  const g = scene.make.graphics({ x: 0, y: 0 }, false)
  const cx = BOSS_BASE_SIZE / 2

  // Crown spikes (behind head)
  g.fillStyle(0xe8c030, 1)
  g.fillTriangle(cx - 12, 10, cx - 8, 0, cx - 5, 10)
  g.fillTriangle(cx - 2, 8, cx, -1, cx + 2, 8)
  g.fillTriangle(cx + 5, 10, cx + 8, 0, cx + 12, 10)

  // Crown base band
  g.fillStyle(0xd4a028, 1)
  g.fillRect(cx - 14, 8, 28, 5)

  // Head
  g.fillStyle(0x6b1515, 1)
  g.fillCircle(cx, 20, 12)

  // Body
  g.fillStyle(0x5a1010, 1)
  g.fillCircle(cx, 33, 16)

  // Glowing red eyes
  g.fillStyle(0xff2020, 1)
  g.fillCircle(cx - 4, 19, 3)
  g.fillCircle(cx + 4, 19, 3)
  g.fillStyle(0xff8080, 1)
  g.fillCircle(cx - 4, 18, 1.5)
  g.fillCircle(cx + 4, 18, 1.5)

  // Tusks
  g.fillStyle(0xe8dfbc, 1)
  g.fillRect(cx - 5, 24, 2.5, 4)
  g.fillRect(cx + 2.5, 24, 2.5, 4)

  // Belt with buckle
  g.fillStyle(0x1a0a0a, 1)
  g.fillRect(cx - 14, 32, 28, 4)
  g.fillStyle(0xd4a028, 1)
  g.fillRect(cx - 3, 31, 6, 6)
  g.fillStyle(0xf0c040, 1)
  g.fillRect(cx - 1.5, 32.5, 3, 3)

  // Outline
  g.lineStyle(1.5, 0x3a0505, 1)
  g.strokeCircle(cx, 20, 12)
  g.strokeCircle(cx, 33, 16)

  g.generateTexture(BOSS_TEXTURE, BOSS_BASE_SIZE, BOSS_BASE_SIZE)
  g.destroy()
}

export interface BossSpawnOptions {
  x: number
  y: number
  hp: number
  damage: number
  moveSpeed: number
  xpValue: number
  goldValue: number
}

/**
 * Pooled Boss entity. Same behavioural contract as Enemy (trackTarget,
 * applyDamage, update, reset) but rendered 2.5× larger with a crimson
 * crown palette. Bosses live in their own pool so RunScene can register
 * a separate physics group for projectile overlaps.
 */
export class Boss implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite
  alive = false
  /**
   * Feature 040 Revision 3 (research R23 "Spawn count"): how many times this pooled boss was
   * spawned; `spawn()` adds 1, nothing else changes it. A locked volley arrow stores it with the
   * boss and lets go when it changes, so it never chases the slot's next boss.
   */
  spawnCount = 0
  hp = 0
  maxHp = 0
  damage = 0
  moveSpeed = 0
  xpValue = 0
  goldValue = 0
  /** Feature 028: the last Golden Ward hit per spark and the band (see Enemy.wardHitMs); reset on spawn. */
  readonly wardHitMs = new Float64Array(WARD_MAX_SPARKS + 1).fill(Number.NEGATIVE_INFINITY)

  /** A boss is never frozen (FR-012); the hit listener only uses it for lifesteal. */
  readonly freezable = false as const

  private hitFlashTimer = 0
  private hitListener: HitListener | null = null

  constructor(scene: Phaser.Scene) {
    ensureBossTexture(scene)

    const sprite = scene.physics.add.sprite(0, 0, BOSS_TEXTURE)
    sprite.setDepth(7)
    sprite.setScale(BOSS_SCALE)
    sprite.setActive(false)
    sprite.setVisible(false)

    const body = sprite.body as Phaser.Physics.Arcade.Body
    // Physics body is expressed in texture-space (pre-scale). Arcade
    // physics automatically multiplies by scale for world collisions.
    const r = BOSS_BASE_SIZE / 2 - 4
    body.setCircle(r, 4, 4)
    body.setAllowGravity(false)
    body.setCollideWorldBounds(false)
    body.enable = false

    sprite.setDataEnabled()
    sprite.setData("entity", this)
    this.sprite = sprite
  }

  spawn(opts: BossSpawnOptions): void {
    this.spawnCount++
    this.alive = true
    this.hp = opts.hp
    this.maxHp = opts.hp
    this.damage = opts.damage
    this.moveSpeed = opts.moveSpeed
    this.xpValue = opts.xpValue
    this.goldValue = opts.goldValue
    this.hitFlashTimer = 0
    this.wardHitMs.fill(Number.NEGATIVE_INFINITY)

    const sprite = this.sprite
    sprite.setPosition(opts.x, opts.y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.clearTint()
    sprite.setScale(BOSS_SCALE)

    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.enable = true
  }

  trackTarget(targetX: number, targetY: number): void {
    if (!this.alive) return
    const dx = targetX - this.sprite.x
    const dy = targetY - this.sprite.y
    const distSq = dx * dx + dy * dy
    const body = this.sprite.body as Phaser.Physics.Arcade.Body
    if (distSq < 4) {
      body.setVelocity(0, 0)
      return
    }
    const invLen = 1 / Math.sqrt(distSq)
    body.setVelocity(dx * invLen * this.moveSpeed, dy * invLen * this.moveSpeed)
  }

  applyDamage(amount: number): boolean {
    if (!this.alive) return false
    const damageDealt = Math.min(amount, this.hp)
    this.hp -= amount
    this.sprite.setTint(0xff4030)
    this.hitFlashTimer = 80
    this.hitListener?.(this, damageDealt)
    return this.hp <= 0
  }

  /** Where the run's hit effects (lifesteal) hear about every hit on this boss. */
  setHitListener(listener: HitListener | null): void {
    this.hitListener = listener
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
    sprite.setScale(BOSS_SCALE)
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
