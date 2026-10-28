import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { EnemyArchetype } from "@/data/waves.config"
import { SWORD_KNOCKBACK_DURATION_MS } from "@/data/basicAttack.config"
import { FREEZE_DURATION_MS, ICY_TINT } from "@/game/entities/HitListener"
import type { HitListener } from "@/game/entities/HitListener"

const ENEMY_SIZE = 40
const ENEMY_RADIUS = ENEMY_SIZE / 2
const ORC_FRAME_SIZE = 480
const ORC_SCALE = ENEMY_SIZE / ORC_FRAME_SIZE

// Physics circle expressed in pre-scale (480 px frame) coordinates.
// World radius = PHYSICS_RADIUS * ORC_SCALE ≈ 18 px.
const PHYSICS_RADIUS = (ENEMY_RADIUS - 2) * (ORC_FRAME_SIZE / ENEMY_SIZE)
const PHYSICS_OFFSET = 2

// ─── Movement / combat thresholds ────────────────────────────────────────────

/**
 * World-pixel distance at which the orc stops walking and starts swinging.
 * Must be less than AXE_REACH_PX + AXE_HIT_RADIUS (= 42 px) so the axe
 * hit zone can still reach the player's torso (BODY_RADIUS 13 px) when the
 * orc is stationary at this distance.
 */
const STOP_DISTANCE = 38
const STOP_DISTANCE_SQ = STOP_DISTANCE * STOP_DISTANCE

// ─── Attack hit zone ─────────────────────────────────────────────────────────

// Attack animation frames (0-indexed) during which the orc's axe is extended.
// 10-frame clip at 20 fps = 0.5 s/cycle (feature 013: 2x swing). Frames 3-6 cover the swing arc.
const ATTACK_DAMAGE_FRAME_MIN = 3
const ATTACK_DAMAGE_FRAME_MAX = 6

// World-space axe hit zone: center is AXE_REACH_PX ahead of the orc in the
// locked attack direction; any player point within AXE_HIT_RADIUS counts.
const AXE_REACH_PX = 24
const AXE_HIT_RADIUS = 18
const AXE_HIT_RADIUS_SQ = AXE_HIT_RADIUS * AXE_HIT_RADIUS

// ─── Texture / animation keys ─────────────────────────────────────────────────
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

type OrcDir = "front" | "back" | "left" | "right"

export interface EnemySpawnOptions {
  archetypeId: EnemyArchetype
  x: number
  y: number
  hp: number
  damage: number
  moveSpeed: number
  xpValue: number
  goldValue: number
}

/**
 * A pooled Orc enemy driven by directional sprite-sheet animations.
 *
 * ## Movement & attack state machine
 *
 * `trackTarget()` is called every frame by EnemyPool.  It drives two states:
 *
 *   WALK  (dist > STOP_DISTANCE):
 *     – Full velocity toward the player.
 *     – Directional walk animation.
 *
 *   ATTACK  (dist <= STOP_DISTANCE):
 *     – Velocity zeroed — the orc stands its ground.
 *     – Directional attack animation (loops indefinitely via repeat: -1).
 *     – Attack direction is LOCKED for the entire animation cycle so the axe
 *       zone stays stable during a swing.  The orc re-aims at the BEGINNING
 *       of each new cycle via the `animationrepeat` event.
 *
 * ## Axe hit zone
 *
 * `attackDamageActive` is set by the `animationupdate` listener to true only
 * during frames 3–6.  `isPlayerInAxeRange()` combines that flag with a
 * geometry check against a circle (radius AXE_HIT_RADIUS) positioned
 * AXE_REACH_PX ahead of the orc in `attackDir`.  RunScene reads this in the
 * Player→Enemy overlap callback.
 */
export class Enemy implements Poolable {
  readonly sprite: Phaser.Physics.Arcade.Sprite
  alive = false
  isDying = false
  archetypeId: EnemyArchetype = "grunt"
  hp = 0
  maxHp = 0
  damage = 0
  moveSpeed = 0
  xpValue = 0
  goldValue = 0
  isElite = false

  /** A regular enemy can be frozen by the hero's freeze option (a boss never is). */
  readonly freezable = true as const

  /** True only during animation frames 3–6 of the attack clip. */
  attackDamageActive = false

  /**
   * True after this orc has successfully landed a hit during the current
   * attack animation cycle.  Reset to false at the start of each new cycle
   * (animationrepeat) and on attack-state entry.
   *
   * RunScene reads this so each orc can only hurt the player ONCE per swing,
   * while multiple orcs can still all connect independently.
   */
  hasDealtDamageThisCycle = false

  private hitFlashTimer = 0
  // Game milliseconds of freeze left; advanced in update() with the game's delta, like
  // hitFlashTimer, so it holds while the game is paused.
  private freezeRemainingMs = 0
  // Knockback slide: game milliseconds left and the slide velocity in px per ms.
  private knockbackRemainingMs = 0
  private knockbackVelX = 0
  private knockbackVelY = 0
  private hitListener: HitListener | null = null
  private currentAnimKey: string | null = null
  private deathCleanup: (() => void) | null = null

  // Direction the orc was facing when it entered the attack state (normalized).
  // Frozen for the entire animation cycle so the axe zone doesn't drift.
  private attackDirX = 0
  private attackDirY = 1

  // Last valid 4-way cardinal direction.  Used as a fallback when the orc
  // is standing exactly on top of the player (distSq ≈ 0).
  private lastDir: OrcDir = "front"

  // True when the orc is in the ATTACK state (dist <= STOP_DISTANCE).
  // Tracked separately from currentAnimKey so re-aim logic can inspect it
  // without string parsing.
  private isInAttackState = false

  // Pending re-aim: set by animationrepeat so that the direction update
  // happens at the animation boundary rather than mid-swing.
  private pendingReAim = false

  constructor(scene: Phaser.Scene) {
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

    // ── animationupdate: gate the axe damage window ───────────────────────
    sprite.on(
      "animationupdate",
      (_anim: Phaser.Animations.Animation, frame: Phaser.Animations.AnimationFrame) => {
        if (!this.alive) return
        const key = this.sprite.anims.currentAnim?.key ?? ""
        this.attackDamageActive =
          key.startsWith("orc_attack") &&
          frame.index >= ATTACK_DAMAGE_FRAME_MIN &&
          frame.index <= ATTACK_DAMAGE_FRAME_MAX
      }
    )

    // ── animationrepeat: re-aim at the start of each attack cycle ─────────
    // The attack animation repeats indefinitely.  At each loop boundary the
    // orc is allowed to update its facing direction so it tracks the player
    // between swings without whipping around mid-swing.
    sprite.on("animationrepeat", () => {
      if (!this.alive || !this.isInAttackState) return
      this.pendingReAim = true
      this.hasDealtDamageThisCycle = false
    })
  }

  spawn(opts: EnemySpawnOptions): void {
    this.alive = true
    this.isDying = false
    this.archetypeId = opts.archetypeId
    this.hp = opts.hp
    this.maxHp = opts.hp
    this.damage = opts.damage
    this.moveSpeed = opts.moveSpeed
    this.xpValue = opts.xpValue
    this.goldValue = opts.goldValue
    this.isElite = false
    this.hitFlashTimer = 0
    // A recycled orc may still be frozen: resume its animation before play() restarts it.
    this.clearFreeze()
    this.clearKnockback()
    this.attackDamageActive = false
    this.hasDealtDamageThisCycle = false
    this.isInAttackState = false
    this.pendingReAim = false
    this.lastDir = "front"
    this.currentAnimKey = ORC_TEXTURES.walkFront

    const sprite = this.sprite
    sprite.setPosition(opts.x, opts.y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setScale(ORC_SCALE)
    sprite.clearTint()
    sprite.setAlpha(1)
    sprite.play(ORC_TEXTURES.walkFront)

    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.enable = true
  }

  /**
   * Called every frame by EnemyPool.  Drives the WALK / ATTACK state machine.
   *
   * WALK  (dist > STOP_DISTANCE): move + directional walk anim.
   * ATTACK (dist <= STOP_DISTANCE): stop + directional attack anim, with the
   *   facing direction locked per-cycle and refreshed at each animation repeat.
   */
  trackTarget(targetX: number, targetY: number): void {
    if (!this.alive) return

    const sprite = this.sprite
    if (this.freezeRemainingMs > 0) {
      // Frozen: no movement and no state change; the animation is paused too.
      ;(sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0)
      return
    }
    if (this.knockbackRemainingMs > 0) {
      // Being pushed back: no chase and no attack; update() slides the sprite.
      ;(sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0)
      return
    }
    const dx = targetX - sprite.x
    const dy = targetY - sprite.y
    const distSq = dx * dx + dy * dy
    const body = sprite.body as Phaser.Physics.Arcade.Body

    // Resolve the 4-way cardinal direction.  When the orc is standing exactly
    // on the player (distSq ≈ 0) the vector is meaningless — fall back to the
    // last valid direction so the animation stays coherent.
    const dir = this.resolveDir(dx, dy, distSq)

    if (distSq <= STOP_DISTANCE_SQ) {
      // ── ATTACK state ────────────────────────────────────────────────────
      body.setVelocity(0, 0)

      const attackKey = `orc_attack_${dir}`
      const justEntered = !this.isInAttackState
      const reAimDue = this.pendingReAim
      this.pendingReAim = false

      if (justEntered) {
        // Entering attack state: lock direction and start animation.
        this.isInAttackState = true
        this.hasDealtDamageThisCycle = false
        this.lockAttackDir(dx, dy, distSq)
        this.currentAnimKey = attackKey
        sprite.play(attackKey, true)
      } else if (reAimDue) {
        // Each animation cycle boundary: re-evaluate direction.
        // If the player moved to a different cardinal quadrant, pivot.
        if (attackKey !== this.currentAnimKey) {
          this.lockAttackDir(dx, dy, distSq)
          this.currentAnimKey = attackKey
          sprite.play(attackKey, true)
        } else {
          // Same quadrant — just refresh the exact angle.
          this.lockAttackDir(dx, dy, distSq)
        }
      }
      // No else: mid-swing, let the animation run without interruption.
    } else {
      // ── WALK state ──────────────────────────────────────────────────────
      if (this.isInAttackState) {
        // Leaving attack state — clear all attack flags immediately.
        this.isInAttackState = false
        this.attackDamageActive = false
        this.pendingReAim = false
        this.hasDealtDamageThisCycle = false
      }

      const invLen = 1 / Math.sqrt(distSq)
      body.setVelocity(dx * invLen * this.moveSpeed, dy * invLen * this.moveSpeed)

      const walkKey = `orc_walk_${dir}`
      if (walkKey !== this.currentAnimKey) {
        this.currentAnimKey = walkKey
        sprite.play(walkKey, true)
      }
    }
  }

  /**
   * Returns true when the player's world position falls inside the axe hit
   * circle AND the attack damage window (frames 3–6) is active.
   */
  isPlayerInAxeRange(playerX: number, playerY: number): boolean {
    if (!this.attackDamageActive) return false
    const axeCX = this.sprite.x + this.attackDirX * AXE_REACH_PX
    const axeCY = this.sprite.y + this.attackDirY * AXE_REACH_PX
    const dx = playerX - axeCX
    const dy = playerY - axeCY
    return dx * dx + dy * dy <= AXE_HIT_RADIUS_SQ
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

  /** Where the run's hit effects (lifesteal, freeze) hear about every hit on this enemy. */
  setHitListener(listener: HitListener | null): void {
    this.hitListener = listener
  }

  /**
   * Starts (or restarts) a slide of `distancePx` straight along (dirX, dirY), away from the hero,
   * over SWORD_KNOCKBACK_DURATION_MS of game time. A frozen enemy and a zero distance are ignored.
   */
  applyKnockback(dirX: number, dirY: number, distancePx: number): void {
    if (!this.alive || distancePx <= 0 || this.freezeRemainingMs > 0) return
    const len = Math.sqrt(dirX * dirX + dirY * dirY)
    if (len < 1e-6) return
    this.knockbackRemainingMs = SWORD_KNOCKBACK_DURATION_MS
    const speedPxPerMs = distancePx / SWORD_KNOCKBACK_DURATION_MS
    this.knockbackVelX = (dirX / len) * speedPxPerMs
    this.knockbackVelY = (dirY / len) * speedPxPerMs
    // The swing is interrupted: the axe stays down until the push ends.
    this.isInAttackState = false
    this.attackDamageActive = false
    this.pendingReAim = false
    this.hasDealtDamageThisCycle = false
  }

  /** True while the freeze countdown runs. */
  get isFrozen(): boolean {
    return this.freezeRemainingMs > 0
  }

  /**
   * Freezes the enemy for 1.5 s of game time, or keeps the longer of the time left and 1.5 s.
   * The animation pauses so a frozen orc does not look like it is still swinging.
   */
  freeze(): void {
    if (!this.alive || this.hp <= 0) return
    this.clearKnockback()
    if (this.freezeRemainingMs <= 0) this.sprite.anims.pause()
    this.freezeRemainingMs = Math.max(this.freezeRemainingMs, FREEZE_DURATION_MS)
    // While the red hit flash shows, update() puts the icy tint back when the flash ends.
    if (this.hitFlashTimer <= 0) this.sprite.setTint(ICY_TINT)
  }

  die(onComplete: () => void): void {
    this.clearFreeze()
    this.clearKnockback()
    this.alive = false
    this.isDying = true
    this.attackDamageActive = false
    this.isInAttackState = false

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
    if (this.knockbackRemainingMs > 0) {
      const stepMs = Math.min(deltaMs, this.knockbackRemainingMs)
      this.knockbackRemainingMs -= stepMs
      this.sprite.setPosition(
        this.sprite.x + this.knockbackVelX * stepMs,
        this.sprite.y + this.knockbackVelY * stepMs
      )
    }
    if (this.freezeRemainingMs > 0) {
      this.freezeRemainingMs -= deltaMs
      if (this.freezeRemainingMs <= 0) {
        this.freezeRemainingMs = 0
        this.sprite.anims.resume()
        if (this.hitFlashTimer <= 0) this.sprite.clearTint()
      }
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= deltaMs
      if (this.hitFlashTimer <= 0) {
        if (this.freezeRemainingMs > 0) this.sprite.setTint(ICY_TINT)
        else this.sprite.clearTint()
      }
    }
  }

  reset(): void {
    this.clearFreeze()
    this.clearKnockback()
    this.alive = false
    this.isDying = false
    this.archetypeId = "grunt"
    this.attackDamageActive = false
    this.hasDealtDamageThisCycle = false
    this.isInAttackState = false
    this.pendingReAim = false
    this.attackDirX = 0
    this.attackDirY = 1
    this.lastDir = "front"
    this.deathCleanup?.()
    this.deathCleanup = null
    this.currentAnimKey = null

    const sprite = this.sprite
    // anims may be undefined when reset() is called during scene shutdown
    // after Phaser has already torn down the animation system.
    if (sprite.anims?.isPlaying) sprite.anims.stop()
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

  // ─── Private helpers ──────────────────────────────────────────────────────

  /** Drops any slide in progress. */
  private clearKnockback(): void {
    this.knockbackRemainingMs = 0
    this.knockbackVelX = 0
    this.knockbackVelY = 0
  }

  /** Ends a freeze without waiting for the countdown: resumes the animation and drops the tint. */
  private clearFreeze(): void {
    if (this.freezeRemainingMs <= 0) return
    this.freezeRemainingMs = 0
    this.sprite.anims?.resume()
    this.sprite.clearTint()
  }

  /**
   * Resolves the delta vector to one of four cardinal directions.
   * Falls back to `lastDir` when the distance is negligible so animations
   * stay coherent when the orc is standing exactly on the player.
   */
  private resolveDir(dx: number, dy: number, distSq: number): OrcDir {
    if (distSq < 1) return this.lastDir
    const dir: OrcDir =
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "front" : "back"
    this.lastDir = dir
    return dir
  }

  /**
   * Records the normalised direction to the player as the axe aim vector.
   * Called on attack-state entry and at each animation-cycle re-aim.
   */
  private lockAttackDir(dx: number, dy: number, distSq: number): void {
    if (distSq < 1) return // keep previous dir when standing on top
    const len = Math.sqrt(distSq)
    this.attackDirX = dx / len
    this.attackDirY = dy / len
  }
}
