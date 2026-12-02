import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { EnemyArchetype, EnemyTraits } from "@/data/enemies.config"
import { ENEMY_TRAITS } from "@/data/enemies.config"
import { turnToward } from "@/data/enemyBehaviour.rules"
import type { BomberStepState, ShamanFireState } from "@/data/enemyBehaviour.rules"
import {
  BOMBER_FLASH_TINT,
  BOMBER_FLASH_TOGGLE_MS,
  SHIELD_TURN_RAD_PER_S,
} from "@/data/enemyTypes.config"
import type { ShieldArcPool } from "@/game/pools/ShieldArcPool"
import { SWORD_KNOCKBACK_DURATION_MS } from "@/data/basicAttack.config"
import { FREEZE_DURATION_MS, ICY_TINT } from "@/game/entities/HitListener"
import type { HitListener } from "@/game/entities/HitListener"
import { WARD_MAX_SPARKS } from "@/data/activeSkills.config"
import { RUSH_CHARGE_MS } from "@/data/eventShapes.rules"
import { CROWD_RADIUS_PX, ELITE_CROWD_RADIUS_MULTIPLIER } from "@/data/crowd.config"
import {
  composeEnemyVelocity,
  heroKeepOutDistance,
  keepOutsideHero,
} from "@/data/crowdSeparation.rules"
import { composeRangedVelocity } from "@/data/enemyBehaviour.rules"

const ENEMY_SIZE = 40
const ENEMY_RADIUS = CROWD_RADIUS_PX
/** An elite (mini-boss) is drawn 1.5x bigger (set by the stage director). */
const ELITE_RADIUS_MULTIPLIER = ELITE_CROWD_RADIUS_MULTIPLIER
const ORC_FRAME_SIZE = 480
const ORC_SCALE = ENEMY_SIZE / ORC_FRAME_SIZE
/** The red tint of a hit; the corpse pool shows it for the flash left at a kill (feature 034). */
export const HIT_FLASH_TINT = 0xff4030

// Physics circle expressed in pre-scale (480 px frame) coordinates.
// World radius = PHYSICS_RADIUS * ORC_SCALE ≈ 18 px.
const PHYSICS_RADIUS = (ENEMY_RADIUS - 2) * (ORC_FRAME_SIZE / ENEMY_SIZE)
// Centres the circle in the frame (source px): (480 - 2 x 216) / 2 = 24. Phaser places the body at
// x + scale x (offset - frameHalf), so the body centre sits on the sprite position at any scale.
const PHYSICS_OFFSET = (ORC_FRAME_SIZE - 2 * PHYSICS_RADIUS) / 2

// ─── Movement / combat thresholds ────────────────────────────────────────────

// STOP_DISTANCE (38 px) and ATTACK_EXIT_MARGIN_PX live in crowd.config.ts; composeEnemyVelocity
// decides walk or attack from them. STOP_DISTANCE must stay below AXE_REACH_PX + AXE_HIT_RADIUS
// (= 42 px) so the axe zone can still reach the hero's torso (BODY_RADIUS 13 px).

// Shared by every enemy: the frame loop runs one enemy at a time, so one scratch object is enough.
const velocityScratch = { vx: 0, vy: 0, inAttack: false }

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
 *   WALK  (dist > STOP_DISTANCE, or beyond STOP_DISTANCE + ATTACK_EXIT_MARGIN_PX once attacking):
 *     – Full velocity toward the player plus the crowd separation push.
 *     – Directional walk animation.
 *
 *   ATTACK  (dist <= STOP_DISTANCE):
 *     – No chase — the orc stands its ground and only the separation push moves it.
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
  /**
   * Feature 040 Revision 3 (research R23 "Spawn count"): how many times this pooled enemy was
   * spawned; `spawn()` adds 1, nothing else changes it. A locked volley arrow stores it with the
   * enemy and lets go when it changes, so it never chases the slot's next enemy.
   */
  spawnCount = 0
  /**
   * Feature 021 (research R4): where the last obstacle pass left this enemy (the spawn position
   * until the first pass). `EnemyPool.resolveObstacles` resolves the move from here to the sprite.
   */
  resolvedX = 0
  resolvedY = 0
  /**
   * Feature 021 (research R14): the side (-1 or 1) this enemy steers round an obstacle it is
   * pressing into; 0 when it touches nothing. Kept while in contact, reset at spawn.
   */
  steerSide = 0
  archetypeId: EnemyArchetype = "grunt"
  hp = 0
  maxHp = 0
  damage = 0
  moveSpeed = 0
  xpValue = 0
  goldValue = 0
  isElite = false

  /** Behaviour, melee flag and look of the current type (feature 016); set by `spawn`. */
  traits: EnemyTraits = ENEMY_TRAITS.grunt

  /**
   * The tint shown when no flash, freeze or bomber flash covers it: the type's look tint, or the
   * elite orange (set by the stage director and the scene). null means the plain sprite.
   */
  baseTint: number | null = null

  /** Stage time of the first hit on this enemy, or -1 before any hit (feature 016). */
  firstHitStageMs = -1
  /** Feature 028: the active-skill clock (ms) until which Toxic Pool counts this enemy as poisoned; 0 = never. */
  poisonedUntilMs = 0
  /**
   * Feature 028: the active-skill clock (ms) of the last Golden Ward hit per spark (slots 0 to 4)
   * and by the Divine Halo's band (slot 5, HALO_BAND_SLOT); -Infinity = never. Built once with the
   * pooled enemy, reset on spawn.
   */
  readonly wardHitMs = new Float64Array(WARD_MAX_SPARKS + 1).fill(Number.NEGATIVE_INFINITY)

  /**
   * The stage time of the current frame, set by the scene (DEV only, feature 016 T027) so a first
   * hit can be stamped without a lookup. Shared by every enemy: the scene is the only writer.
   */
  private static currentStageMs = 0

  static setStageTimeMs(stageTimeMs: number): void {
    Enemy.currentStageMs = stageTimeMs
  }

  /** Shaman fire timer, advanced by the pool. */
  readonly shamanFire: ShamanFireState = { timerMs: 0 }

  /** Bomber approach/priming state, advanced by the pool. */
  readonly bomber: BomberStepState = { state: "approach", remainingMs: 0 }

  /** Direction the shieldbearer's shield faces, in radians (0 = +x). */
  shieldFacingRad = 0
  /** True until the first tracked frame after a spawn or restore, which snaps the facing to the hero. */
  private shieldFacingPending = true

  /**
   * Rush charge (feature 015 T022): while `chargeRemainingMs` is above 0 the enemy moves on this
   * fixed heading instead of chasing. Set by `startCharge`, counted down in `update`.
   */
  chargeHeadingX = 0
  chargeHeadingY = 0
  chargeRemainingMs = 0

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

  /** Hit flash time left in ms (0 when none); the corpse pool copies it at a kill (feature 034). */
  get hitFlashRemainingMs(): number {
    return Math.max(0, this.hitFlashTimer)
  }

  // Game milliseconds of freeze left; advanced in update() with the game's delta, like
  // hitFlashTimer, so it holds while the game is paused.
  private freezeRemainingMs = 0
  // Knockback slide: game milliseconds left and the slide velocity in px per ms.
  private knockbackRemainingMs = 0
  private knockbackVelX = 0
  private knockbackVelY = 0
  private hitListener: HitListener | null = null
  // Scale of the type's look; the crowd and body radius follow it.
  private lookScale = 1
  private shieldArcs: ShieldArcPool | null = null
  private shieldArc: Phaser.GameObjects.Image | null = null
  // Bomber flash: whether the flash tint shows now, and the time since its last toggle.
  private bomberFlashing = false
  private bomberFlashOn = false
  private bomberFlashClockMs = 0
  private currentAnimKey: string | null = null

  // Direction the orc was facing when it entered the attack state (normalized).
  // Frozen for the entire animation cycle so the axe zone doesn't drift.
  private attackDirX = 0
  private attackDirY = 1

  // Last valid 4-way cardinal direction.  Used as a fallback when the orc
  // is standing exactly on top of the player (distSq ≈ 0).
  private lastDir: OrcDir = "front"

  // True when the orc is in the ATTACK state (see composeEnemyVelocity).
  // Tracked separately from currentAnimKey so re-aim logic can inspect it
  // without string parsing.
  private isInAttackState = false

  /**
   * True while the enemy holds its place (feature 015 T043, FR-027a): it is blocked by an enemy
   * ahead and does not chase. Set by `trackTarget`; never true for an attacker, a charging rush
   * enemy, a boss, or a frozen or knocked-back enemy. The pool feeds it back into the next
   * separation pass, which keeps a holder holding a little longer (no flicker). Always false
   * while `HOLD_ENABLED` is false.
   */
  isHolding = false

  /** False for a boss and while a rush charge runs: such an enemy never holds (T043). */
  get canHold(): boolean {
    return this.archetypeId !== "boss" && this.chargeRemainingMs <= 0
  }

  /**
   * True while the enemy is in the attack state (within STOP_DISTANCE of the hero, with the exit
   * hysteresis). The scene hurts the hero by this distance, not only by body overlap (T038).
   */
  get isAttacking(): boolean {
    return this.alive && this.isInAttackState && this.traits.melee
  }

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

  /** Sets the pool the shieldbearer arcs come from (null: no arcs). Set once by the enemy pool. */
  setShieldArcs(pool: ShieldArcPool | null): void {
    this.shieldArcs = pool
  }

  spawn(opts: EnemySpawnOptions): void {
    this.spawnCount++
    this.isHolding = false
    this.alive = true
    this.archetypeId = opts.archetypeId
    this.traits = ENEMY_TRAITS[opts.archetypeId]
    this.lookScale = this.traits.look.scale
    this.baseTint = this.traits.look.tint
    this.firstHitStageMs = -1
    this.resetTypeState()
    this.hp = opts.hp
    this.maxHp = opts.hp
    this.damage = opts.damage
    this.moveSpeed = opts.moveSpeed
    this.xpValue = opts.xpValue
    this.goldValue = opts.goldValue
    this.isElite = false
    this.chargeRemainingMs = 0
    this.chargeHeadingX = 0
    this.chargeHeadingY = 0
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
    this.resolvedX = opts.x
    this.resolvedY = opts.y
    this.steerSide = 0
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setScale(ORC_SCALE * this.lookScale)
    this.restoreTint()
    sprite.setAlpha(1)
    sprite.play(ORC_TEXTURES.walkFront)
    if (this.traits.behaviour === "shield") this.takeShieldArc()

    const body = sprite.body as Phaser.Physics.Arcade.Body
    body.enable = true
  }

  /**
   * Called every frame by EnemyPool.  Drives the WALK / ATTACK state machine.
   *
   * WALK  (dist > STOP_DISTANCE): move + directional walk anim.
   * ATTACK (dist <= STOP_DISTANCE): stand + directional attack anim, with the
   *   facing direction locked per-cycle and refreshed at each animation repeat.
   * The velocity always comes from composeEnemyVelocity (chase + separation in walk, separation
   * only in attack); an attacker leaves the attack state beyond STOP_DISTANCE +
   * ATTACK_EXIT_MARGIN_PX, so a pushed attacker does not flicker. `sepX` / `sepY` is the crowd
   * push in px/s; frozen and knocked-back enemies ignore it. With `dtSeconds` > 0 the hero is an
   * immovable body: the velocity never takes the enemy inside the hero keep-out ring (T038).
   * `blocked` (FR-027a) stops the chase of a walker: it holds its place and only the push moves
   * it. It has no effect on an attacker, a charging enemy or a boss.
   */
  trackTarget(
    targetX: number,
    targetY: number,
    sepX = 0,
    sepY = 0,
    dtSeconds = 0,
    blocked = false
  ): void {
    if (!this.alive) return
    this.isHolding = false

    const sprite = this.sprite
    if (this.freezeRemainingMs > 0) {
      // Frozen: no movement and no state change; the animation is paused too.
      ;(sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0)
      return
    }
    const dx = targetX - sprite.x
    const dy = targetY - sprite.y
    // The shield turns toward the hero even while knocked back (never while frozen).
    if (this.traits.behaviour === "shield" && dtSeconds > 0) {
      if (this.shieldFacingPending) {
        // First tracked frame after a spawn or restore: face the hero at once, no visible back.
        this.shieldFacingPending = false
        this.shieldFacingRad = Math.atan2(dy, dx)
      }
      this.shieldFacingRad = turnToward(
        this.shieldFacingRad,
        Math.atan2(dy, dx),
        SHIELD_TURN_RAD_PER_S,
        dtSeconds
      )
    }
    if (this.knockbackRemainingMs > 0) {
      // Being pushed back: no chase and no attack; update() slides the sprite.
      ;(sprite.body as Phaser.Physics.Arcade.Body).setVelocity(0, 0)
      return
    }
    const body = sprite.body as Phaser.Physics.Arcade.Body
    if (this.chargeRemainingMs > 0) {
      this.chargeOnHeading(body, sepX, sepY, dx, dy, dtSeconds)
      return
    }
    const distSq = dx * dx + dy * dy

    // Resolve the 4-way cardinal direction.  When the orc is standing exactly
    // on the player (distSq ≈ 0) the vector is meaningless — fall back to the
    // last valid direction so the animation stays coherent.
    const dir = this.resolveDir(dx, dy, distSq)
    const holds = blocked && this.archetypeId !== "boss"

    if (this.traits.behaviour === "ranged") {
      composeRangedVelocity(dx, dy, distSq, this.moveSpeed, sepX, sepY, velocityScratch)
      velocityScratch.inAttack = false
    } else if (this.traits.behaviour === "bomber" && this.bomber.state === "priming") {
      // A priming bomber stands still; only the crowd push moves it.
      velocityScratch.vx = sepX
      velocityScratch.vy = sepY
      velocityScratch.inAttack = false
    } else {
      composeEnemyVelocity(
        dx,
        dy,
        distSq,
        this.moveSpeed,
        sepX,
        sepY,
        this.isInAttackState,
        velocityScratch,
        holds
      )
      // A non-melee type (the bomber on approach) never swings.
      if (!this.traits.melee) velocityScratch.inAttack = false
    }
    this.isHolding = holds && !velocityScratch.inAttack
    if (dtSeconds > 0) {
      keepOutsideHero(
        dx,
        dy,
        distSq,
        heroKeepOutDistance(this.bodyRadius),
        dtSeconds,
        this.moveSpeed,
        velocityScratch
      )
    }
    body.setVelocity(velocityScratch.vx, velocityScratch.vy)

    if (velocityScratch.inAttack) {
      // ── ATTACK state ────────────────────────────────────────────────────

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

      const walkKey = `orc_walk_${dir}`
      if (walkKey !== this.currentAnimKey) {
        this.currentAnimKey = walkKey
        sprite.play(walkKey, true)
      }
    }
  }

  /** Body radius for the crowd separation: half the sprite size, 1.5x for a mini-boss. */
  get crowdRadius(): number {
    const radius = ENEMY_RADIUS * this.lookScale
    return this.isElite ? radius * ELITE_RADIUS_MULTIPLIER : radius
  }

  /** Radius of the physics circle in world px (scales with the mini-boss size). */
  get bodyRadius(): number {
    const baseRadius = (ENEMY_RADIUS - 2) * this.lookScale
    return this.isElite ? baseRadius * ELITE_RADIUS_MULTIPLIER : baseRadius
  }

  /** Starts a rush charge: move on the unit heading (dirX, dirY) for RUSH_CHARGE_MS. */
  startCharge(dirX: number, dirY: number): void {
    this.chargeHeadingX = dirX
    this.chargeHeadingY = dirY
    this.chargeRemainingMs = RUSH_CHARGE_MS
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
    if (this.firstHitStageMs < 0) this.firstHitStageMs = Enemy.currentStageMs
    this.hp -= amount
    this.sprite.setTint(HIT_FLASH_TINT)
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

  /**
   * Feature 034 (research R1; contract C3): ends the enemy's gameplay at the kill and hides it, so
   * its slot is free at once. The death clip plays on a corpse (`CorpsePool.spawnFrom`, called
   * first), so there is no clip, callback or listener here. No `reset()` either: the reward fields
   * and the position stay as they were at the kill until `spawn()` takes the slot again.
   */
  die(): void {
    this.isHolding = false
    this.clearFreeze()
    this.clearKnockback()
    this.alive = false
    this.attackDamageActive = false
    this.isInAttackState = false
    this.pendingReAim = false
    this.hasDealtDamageThisCycle = false
    this.giveShieldArc()

    const sprite = this.sprite
    const body = sprite.body as Phaser.Physics.Arcade.Body | undefined
    if (body) {
      body.enable = false
      body.setVelocity(0, 0)
    }

    this.currentAnimKey = null
    if (sprite.anims?.isPlaying) sprite.anims.stop()
    sprite.setActive(false)
    sprite.setVisible(false)
  }

  update(deltaMs: number): void {
    if (!this.alive) return
    if (this.chargeRemainingMs > 0)
      this.chargeRemainingMs = Math.max(0, this.chargeRemainingMs - deltaMs)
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
        if (this.hitFlashTimer <= 0) this.restoreTint()
      }
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= deltaMs
      if (this.hitFlashTimer <= 0) this.restoreTint()
    }
    this.updateBomberFlash(deltaMs)
    const arc = this.shieldArc
    if (arc !== null) {
      arc.setPosition(this.sprite.x, this.sprite.y)
      arc.setRotation(this.shieldFacingRad)
    }
  }

  reset(): void {
    this.isHolding = false
    this.clearFreeze()
    this.clearKnockback()
    this.alive = false
    this.archetypeId = "grunt"
    this.attackDamageActive = false
    this.hasDealtDamageThisCycle = false
    this.isInAttackState = false
    this.pendingReAim = false
    this.chargeRemainingMs = 0
    this.attackDirX = 0
    this.attackDirY = 1
    this.lastDir = "front"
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
    this.giveShieldArc()
    this.resetTypeState()
    this.traits = ENEMY_TRAITS.grunt
    this.lookScale = 1
    this.baseTint = null
    this.firstHitStageMs = -1
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  /** Rush charge step: full speed on the fixed heading with the matching walk animation. */
  private chargeOnHeading(
    body: Phaser.Physics.Arcade.Body,
    sepX: number,
    sepY: number,
    heroDx: number,
    heroDy: number,
    dtSeconds: number
  ): void {
    if (this.isInAttackState) {
      this.isInAttackState = false
      this.attackDamageActive = false
      this.pendingReAim = false
      this.hasDealtDamageThisCycle = false
    }
    velocityScratch.vx = this.chargeHeadingX * this.moveSpeed + sepX
    velocityScratch.vy = this.chargeHeadingY * this.moveSpeed + sepY
    if (dtSeconds > 0) {
      keepOutsideHero(
        heroDx,
        heroDy,
        heroDx * heroDx + heroDy * heroDy,
        heroKeepOutDistance(this.bodyRadius),
        dtSeconds,
        this.moveSpeed,
        velocityScratch
      )
    }
    body.setVelocity(velocityScratch.vx, velocityScratch.vy)
    const walkKey = `orc_walk_${this.resolveDir(this.chargeHeadingX, this.chargeHeadingY, 1)}`
    if (walkKey !== this.currentAnimKey) {
      this.currentAnimKey = walkKey
      this.sprite.play(walkKey, true)
    }
  }

  /** Clears the per-type state: the shaman timer, the bomber and its flash, the shield facing. */
  private resetTypeState(): void {
    this.shamanFire.timerMs = 0
    this.bomber.state = "approach"
    this.bomber.remainingMs = 0
    this.bomberFlashing = false
    this.bomberFlashOn = false
    this.bomberFlashClockMs = 0
    this.shieldFacingRad = 0
    this.shieldFacingPending = true
    this.poisonedUntilMs = 0
    this.wardHitMs.fill(Number.NEGATIVE_INFINITY)
  }

  /** Puts the tint that applies now: icy while frozen, the bomber flash, else the base tint. */
  private restoreTint(): void {
    if (this.freezeRemainingMs > 0) {
      this.sprite.setTint(ICY_TINT)
    } else if (this.bomberFlashOn) {
      this.sprite.setTint(BOMBER_FLASH_TINT)
    } else if (this.baseTint === null) {
      this.sprite.clearTint()
    } else {
      this.sprite.setTint(this.baseTint)
    }
  }

  /** While priming (and not frozen) the bomber toggles its flash tint every 100 ms. */
  private updateBomberFlash(deltaMs: number): void {
    if (this.traits.behaviour !== "bomber" || this.bomber.state !== "priming") return
    if (this.freezeRemainingMs > 0) return
    let changed = false
    if (!this.bomberFlashing) {
      this.bomberFlashing = true
      this.bomberFlashOn = true
      this.bomberFlashClockMs = 0
      changed = true
    } else {
      this.bomberFlashClockMs += deltaMs
      if (this.bomberFlashClockMs >= BOMBER_FLASH_TOGGLE_MS) {
        this.bomberFlashClockMs -= BOMBER_FLASH_TOGGLE_MS
        this.bomberFlashOn = !this.bomberFlashOn
        changed = true
      }
    }
    if (changed && this.hitFlashTimer <= 0) this.restoreTint()
  }

  private takeShieldArc(): void {
    this.shieldArc = this.shieldArcs?.take() ?? null
    this.shieldArc?.setScale(this.lookScale)
  }

  private giveShieldArc(): void {
    if (this.shieldArc === null) return
    this.shieldArcs?.give(this.shieldArc)
    this.shieldArc = null
  }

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
    this.restoreTint()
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
