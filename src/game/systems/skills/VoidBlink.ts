import * as Phaser from "phaser"
import { pickAutoBlinkTarget } from "@/game/util/pickAutoBlinkTarget"
import type { Player } from "@/game/entities/Player"
import type { Rng } from "@/data/rng"
import { pushOutOfObstacles } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { blinkCirclePulseAlpha, blinkCircleScale } from "@/data/specialSkills.rules"
import { MANA_SHIELD_FRAME_COUNT, VOID_BLAST_FRAME_COUNT } from "@/data/effectArt.config"
import { EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import { LightningEffectSystem } from "@/game/systems/LightningEffectSystem"
import type { BeamAnchor } from "@/game/systems/attacks/AttackStrategy"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { SkillRunner } from "@/game/systems/skills/SkillRunner"
import type { AreaHit, SkillHits } from "@/game/systems/skills/skillHits"
import {
  BLINK_AURA_RADIUS,
  BLINK_AUTO_MIN_DISTANCE,
  BLINK_AUTO_VIEW_MARGIN,
  BLINK_BLAST_RADIUS,
  BLINK_BOLT_INTERVAL_MS,
  BLINK_BOLT_OUTSIDE_PX,
  BLINK_BOLT_POOL_SIZE,
  BLINK_CIRCLE_DEPTH,
  BLINK_CIRCLE_RING_TINT,
  BLINK_CIRCLE_TINT,
  BLINK_DAMAGE_MULT,
  BLINK_DEPARTURE_MS,
  BLINK_DEPARTURE_TINT,
  BLINK_LANDING_DEPTH,
  BLINK_LANDING_EFFECT,
  BLINK_LANDING_FPS,
  BLINK_SHIELD_ALPHA,
  BLINK_SHIELD_DEPTH,
  BLINK_SHIELD_EFFECT,
  BLINK_SHIELD_FADE_MS,
  BLINK_SHIELD_FPS,
  BLINK_SHIELD_MS,
  BLINK_SHIELD_ORIGIN_Y,
  BLINK_SHIELD_WIDTH_PX,
  BLINK_TARGETING_LIMIT_MS,
  BLINK_TIME_SCALE,
  WORLD_CLAMP,
} from "@/data/specialSkills.config"

/** What the Void Blink needs from `SpecialSkillSystem`, which owns the time scale and the cooldown. */
export interface VoidBlinkHooks {
  /** Sets the world time scale (BLINK_TIME_SCALE while aiming, 1 otherwise). */
  setTimeScale: (scale: number) => void
  /** Resumes the cooldown the cast held. */
  releaseCooldown: () => void
  /** True once the run has ended: a tap or the automatic blink then only tears the targeting down. */
  isDisabled: () => boolean
}

/**
 * Mage: Void Blink.
 *
 * PHASE 1 — Targeting Mode.
 *
 * Time is slowed to BLINK_TIME_SCALE (0.2) via two mechanisms working in
 * concert:
 *   a) RunScene.update() multiplies its `delta` by `this.specialSkills.timeScale`
 *      before passing it to the player, enemy, projectile, and combat systems.
 *   b) update() (called after enemies.update) multiplies every live physics
 *      body's current velocity by BLINK_TIME_SCALE each frame, overriding the
 *      full-speed setVelocity calls made by trackTarget.
 *
 * The charge art (feature 027): a pulsing cyan circle and short lightning bolts. All of it is built once with the skill and stepped in
 * update() on the raw delta, so it keeps normal speed while the world runs at 0.2x and stops on pause.
 *
 * A one-shot `scene.input.once('pointerdown', ...)` handler awaits the
 * player's tap/click to select a destination, then fires Phase 2. If no tap comes within
 * BLINK_TARGETING_LIMIT_MS of play time, update() fires Phase 2 at a random spot (FR-020).
 */
export class VoidBlink implements SkillRunner {
  private readonly scene: Phaser.Scene
  private readonly player: Player
  private readonly enemies: EnemyPool
  private readonly projectiles: ProjectilePool
  private readonly hits: SkillHits
  /** The run's skills stream (the auto-blink target). */
  private readonly random: Rng
  private readonly hooks: VoidBlinkHooks
  /** The stage's obstacle field (feature 021); null = no obstacles, the blink lands as aimed. */
  private obstacles: ObstacleField | null = null
  /** Scratch point for the blink landing (no allocation). */
  private readonly landingScratch = { x: 0, y: 0 }
  /** Refilled per blink (no allocation); the blast pushes nobody. */
  private readonly hit: AreaHit = {
    centreX: 0,
    centreY: 0,
    radius: BLINK_BLAST_RADIUS,
    multiplier: BLINK_DAMAGE_MULT,
    knockback: 0,
  }

  /** The targeting circle: drawn once, shown and hidden per cast. */
  private readonly circle: Phaser.GameObjects.Graphics
  /** The departure flash: drawn once, played from the old position. */
  private readonly departureFlash: Phaser.GameObjects.Graphics
  private readonly landing: Phaser.GameObjects.Sprite
  /** The charge bolts: their own small instance, stepped on the raw delta (research R4). */
  private readonly bolts: LightningEffectSystem
  /** Anchors a bolt to the Mage's container (the Player's own anchor is the staff crystal). */
  private readonly boltAnchor: BeamAnchor
  private readonly landingFrames: readonly string[]
  /** Source width of the landing frame, to scale the sprite to a width in px. */
  private readonly landingSourceWidth: number
  private readonly boltEnd = { x: 0, y: 0 }
  /** The landing shield sprite (play-test round 2): built once, looped while the shield is up. */
  private readonly shield: Phaser.GameObjects.Sprite
  private readonly shieldFrames: readonly string[]

  private blinkActive = false
  /** Play time (sum of raw update deltas) since targeting opened; reset by tearDownBlink(). */
  private blinkTargetingMs = 0
  /** Raw time since the last bolt started. */
  private boltClockMs = 0
  /** Time since the departure flash / the landing art started; -1 = not playing. */
  private departureMs = -1
  private landingMs = -1
  private landingFrameIndex = -1
  /** Game time left on the landing shield; 0 = no shield. */
  private shieldRemainingMs = 0
  /** Game time since the shield started, for its frame loop. */
  private shieldElapsedMs = 0
  private shieldFrameIndex = -1
  private blinkPointerHandler: ((ptr: Phaser.Input.Pointer) => void) | null = null
  private lastBlinkAimDownTime = -1

  constructor(
    scene: Phaser.Scene,
    player: Player,
    enemies: EnemyPool,
    projectiles: ProjectilePool,
    hits: SkillHits,
    random: Rng,
    hooks: VoidBlinkHooks
  ) {
    this.scene = scene
    this.player = player
    this.enemies = enemies
    this.projectiles = projectiles
    this.hits = hits
    this.random = random
    this.hooks = hooks

    this.circle = scene.add.graphics()
    this.circle.setDepth(BLINK_CIRCLE_DEPTH)
    this.drawCircle(this.circle)
    this.circle.setVisible(false)

    // The landing frames follow the swap key (research R1a): "voidBlast" today.
    this.landingFrames = Array.from(
      { length: VOID_BLAST_FRAME_COUNT },
      (_unused, index) => `${BLINK_LANDING_EFFECT}/${index}`
    )
    this.landing = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, this.landingFrames[0])
    this.landing.setDepth(BLINK_LANDING_DEPTH)
    this.landing.setVisible(false)
    this.landingSourceWidth = scene.textures.getFrame(
      EFFECTS_ATLAS_KEY,
      this.landingFrames[0]
    ).realWidth
    this.landing.setScale((2 * BLINK_BLAST_RADIUS) / this.landingSourceWidth)

    this.departureFlash = scene.add.graphics()
    this.departureFlash.setDepth(12)
    this.drawDepartureFlash(this.departureFlash)
    this.departureFlash.setVisible(false)

    this.bolts = new LightningEffectSystem(scene, { beams: BLINK_BOLT_POOL_SIZE, halos: 0 })
    this.boltAnchor = {
      writeBeamStart: (out) => {
        out.x = this.player.container.x
        out.y = this.player.container.y
        return true
      },
    }

    this.shieldFrames = Array.from(
      { length: MANA_SHIELD_FRAME_COUNT },
      (_unused, index) => `${BLINK_SHIELD_EFFECT}/${index}`
    )
    this.shield = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, this.shieldFrames[0])
    this.shield.setDepth(BLINK_SHIELD_DEPTH)
    this.shield.setOrigin(0.5, BLINK_SHIELD_ORIGIN_Y)
    this.shield.setScale(
      BLINK_SHIELD_WIDTH_PX /
        scene.textures.getFrame(EFFECTS_ATLAS_KEY, this.shieldFrames[0]).realWidth
    )
    this.shield.setVisible(false)
  }

  /** True while the landing shield is up: the Mage takes no damage (FR-015a). */
  get isShielded(): boolean {
    return this.shieldRemainingMs > 0
  }

  /** True while the Void Blink is aiming (the next press picks its target). */
  get isAiming(): boolean {
    return this.blinkActive
  }

  /**
   * The `downTime` of the press that aimed the last Blink (-1 before any). The ground tooltip
   * ignores that press whichever `pointerdown` handler runs first.
   */
  get aimDownTime(): number {
    return this.lastBlinkAimDownTime
  }

  /** Takes the stage's obstacle field (null on shutdown and for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  start(): void {
    if (this.blinkActive) return
    this.blinkActive = true
    this.hooks.setTimeScale(BLINK_TIME_SCALE)
    this.enterBlinkTargetingMode()
  }

  /**
   * Called every active frame with the RAW frame delta (play time, not the slowed delta).
   *
   * Steps the departure flash, the landing art and the landing shield (the time scale is 1 whenever they play, so the
   * raw delta is the game-speed delta). While aiming: counts the targeting time. At
   * BLINK_TARGETING_LIMIT_MS without a tap, the Mage blinks automatically (FR-020) and this
   * method returns, so the velocity scaling below does not run on a frame after the blink has
   * ended. Steps the charge art (circle, bolts) on the raw delta, glued to the player
   * as he drifts. Applies BLINK_TIME_SCALE to every live enemy and projectile body velocity.
   */
  update(deltaMs: number): void {
    this.stepDeparture(deltaMs)
    this.stepLanding(deltaMs)
    this.stepShield(deltaMs)
    if (!this.blinkActive) return

    if (deltaMs > 0) this.blinkTargetingMs += deltaMs
    if (this.blinkTargetingMs >= BLINK_TARGETING_LIMIT_MS) {
      this.autoBlink()
      return
    }

    this.stepCharge(deltaMs)

    for (const enemy of this.enemies.all) {
      if (!enemy.alive) continue
      const body = enemy.sprite.body as Phaser.Physics.Arcade.Body
      body.setVelocity(body.velocity.x * BLINK_TIME_SCALE, body.velocity.y * BLINK_TIME_SCALE)
    }

    const allProj = this.projectiles.pool.all
    for (let i = 0; i < allProj.length; i++) {
      const p = allProj[i]
      if (!p.alive) continue
      const body = p.sprite.body as Phaser.Physics.Arcade.Body
      body.setVelocity(body.velocity.x * BLINK_TIME_SCALE, body.velocity.y * BLINK_TIME_SCALE)
    }
  }

  /** Back to idle: the targeting torn down and every piece of art hidden (FR-026). */
  clear(): void {
    this.tearDownBlink()
    this.departureMs = -1
    this.departureFlash.setVisible(false)
    this.landingMs = -1
    this.landing.setVisible(false)
    this.endShield()
  }

  destroy(): void {
    this.clear()
    this.circle.destroy()
    this.landing.destroy()
    this.shield.destroy()
    this.departureFlash.destroy()
  }

  private enterBlinkTargetingMode(): void {
    this.boltClockMs = 0
    this.stepCharge(0)
    this.circle.setVisible(true)

    this.blinkPointerHandler = (pointer: Phaser.Input.Pointer) => {
      this.lastBlinkAimDownTime = pointer.downTime
      this.executeVoidBlink(pointer.worldX, pointer.worldY)
    }
    this.scene.input.once("pointerdown", this.blinkPointerHandler)
  }

  /**
   * Places and advances the charge art for the current targeting time: the circle's scale and
   * pulse and the bolts.
   */
  private stepCharge(deltaMs: number): void {
    const share = Math.min(1, this.blinkTargetingMs / BLINK_TARGETING_LIMIT_MS)
    const x = this.player.container.x
    const y = this.player.container.y
    const circleScale = blinkCircleScale(share)

    this.circle.setPosition(x, y)
    this.circle.setScale(circleScale)
    this.circle.setAlpha(blinkCirclePulseAlpha(this.blinkTargetingMs))

    // Existing bolts first, so a bolt started now is not aged by the delta that started it.
    this.bolts.update(deltaMs)
    this.boltClockMs += deltaMs
    while (this.boltClockMs >= BLINK_BOLT_INTERVAL_MS) {
      this.boltClockMs -= BLINK_BOLT_INTERVAL_MS
      const angle = Math.random() * Math.PI * 2 // visual-only random
      const reach = BLINK_AURA_RADIUS * circleScale + BLINK_BOLT_OUTSIDE_PX
      this.boltEnd.x = x + Math.cos(angle) * reach
      this.boltEnd.y = y + Math.sin(angle) * reach
      this.bolts.playBeam(x, y, this.boltEnd.x, this.boltEnd.y, this.boltAnchor)
    }
  }

  // stepDeparture and stepLanding take the raw delta: the time scale is already back to 1 while
  // they play (the blink ends the slow motion).
  private stepDeparture(deltaMs: number): void {
    if (this.departureMs < 0) return
    this.departureMs += deltaMs
    if (this.departureMs >= BLINK_DEPARTURE_MS) {
      this.departureMs = -1
      this.departureFlash.setVisible(false)
      return
    }
    this.applyDeparture()
  }

  // Cubic ease-out of the departure flash: 1 - (1 - t)^3.
  private applyDeparture(): void {
    const remaining = 1 - this.departureMs / BLINK_DEPARTURE_MS
    const eased = 1 - remaining * remaining * remaining
    this.departureFlash.setScale(1 + 0.6 * eased)
    this.departureFlash.setAlpha(1 - eased)
  }

  private stepLanding(deltaMs: number): void {
    if (this.landingMs < 0) return
    this.landingMs += deltaMs
    const frameIndex = Math.floor((this.landingMs * BLINK_LANDING_FPS) / 1000)
    if (frameIndex >= this.landingFrames.length) {
      this.landingMs = -1
      this.landing.setVisible(false)
      return
    }
    if (frameIndex !== this.landingFrameIndex) {
      this.landingFrameIndex = frameIndex
      this.landing.setFrame(this.landingFrames[frameIndex])
    }
  }

  // The shield counts the game delta (the time scale is 1 once the blink has landed).
  private stepShield(deltaMs: number): void {
    if (this.shieldRemainingMs <= 0) return
    this.shieldRemainingMs -= deltaMs
    this.shieldElapsedMs += deltaMs
    if (this.shieldRemainingMs <= 0) {
      this.endShield()
      return
    }
    this.applyShield()
  }

  // Follows the Mage, loops the frames and fades over the last BLINK_SHIELD_FADE_MS.
  private applyShield(): void {
    this.shield.setPosition(this.player.container.x, this.player.container.y)
    const frameIndex =
      Math.floor((this.shieldElapsedMs * BLINK_SHIELD_FPS) / 1000) % this.shieldFrames.length
    if (frameIndex !== this.shieldFrameIndex) {
      this.shieldFrameIndex = frameIndex
      this.shield.setFrame(this.shieldFrames[frameIndex])
    }
    const fade = Math.min(1, this.shieldRemainingMs / BLINK_SHIELD_FADE_MS)
    this.shield.setAlpha(BLINK_SHIELD_ALPHA * fade)
  }

  private startShield(): void {
    this.shieldRemainingMs = BLINK_SHIELD_MS
    this.shieldElapsedMs = 0
    this.shieldFrameIndex = -1
    this.applyShield()
    this.shield.setVisible(true)
  }

  private endShield(): void {
    this.shieldRemainingMs = 0
    this.shield.setVisible(false)
  }

  private startDeparture(x: number, y: number): void {
    this.departureMs = 0
    this.departureFlash.setPosition(x, y)
    this.applyDeparture()
    this.departureFlash.setVisible(true)
  }

  private startLanding(x: number, y: number): void {
    this.landingMs = 0
    this.landingFrameIndex = 0
    this.landing.setPosition(x, y)
    this.landing.setFrame(this.landingFrames[0])
    this.landing.setVisible(true)
  }

  /**
   * The targeting window ran out without a tap (FR-020): blink to a random spot inside the
   * visible view, at least BLINK_AUTO_MIN_DISTANCE from the hero where the view allows it.
   * The blast, teleport and cooldown release are identical to a tapped blink. The pointer
   * handler is removed by tearDownBlink() at the end of executeVoidBlink().
   */
  private autoBlink(): void {
    const target = pickAutoBlinkTarget({
      view: this.scene.cameras.main.worldView,
      margin: BLINK_AUTO_VIEW_MARGIN,
      worldClamp: WORLD_CLAMP,
      hero: this.player.container,
      minDistance: BLINK_AUTO_MIN_DISTANCE,
      random: this.random,
    })
    this.executeVoidBlink(target.x, target.y)
  }

  /**
   * PHASE 2 — Execute the Blink.
   *
   *  1. Clamp the tap/click world coordinate to safe world bounds.
   *  2. Hide the charge art and flash the departure point (pooled, at the old position).
   *  3. Teleport: set container position → zero out the physics body velocity
   *     so there is no residual movement from the old trajectory.
   *  4. Start the landing art (the Explosion frames at the landing point).
   *  5. AoE energy blast (`SkillHits`), last: every enemy and boss within BLINK_BLAST_RADIUS takes
   *     BLINK_DAMAGE_MULT × atk with its own crit; kills go through the scene callbacks. A
   *     final-boss kill may call clear() synchronously, which hides the art just started.
   *  6. Restore time and tear down targeting state.
   */
  private executeVoidBlink(worldX: number, worldY: number): void {
    // The run ended (the hero died, the scene keeps running for the Died clip): the world is
    // stopped. Targeting is torn down so the slow-motion scale and the cooldown hold are released.
    if (this.hooks.isDisabled()) {
      this.tearDownBlink()
      return
    }

    let targetX = Phaser.Math.Clamp(worldX, -WORLD_CLAMP, WORLD_CLAMP)
    let targetY = Phaser.Math.Clamp(worldY, -WORLD_CLAMP, WORLD_CLAMP)
    // Feature 021: never land inside an obstacle; the blast and the arrival effect follow.
    if (this.obstacles) {
      const landing = this.landingScratch
      if (pushOutOfObstacles(this.obstacles, targetX, targetY, HERO_BODY_RADIUS, landing)) {
        targetX = landing.x
        targetY = landing.y
      }
    }

    // ── 2. Departure flash ────────────────────────────────────────────────
    this.hideChargeArt()
    this.startDeparture(this.player.container.x, this.player.container.y)

    // ── 3. Teleport ───────────────────────────────────────────────────────
    this.player.container.setPosition(targetX, targetY)
    const playerBody = this.player.container.body as Phaser.Physics.Arcade.Body
    playerBody.setVelocity(0, 0)

    // ── 4. Arrival VFX, then the AoE energy blast ─────────────────────────
    this.startLanding(targetX, targetY)
    // The shield starts before the blast, so a final-boss kill that clears the skill ends it too
    this.startShield()

    this.hit.centreX = targetX
    this.hit.centreY = targetY
    this.hits.hitArea(this.hit)

    // ── 5. Restore time and resume the cooldown (tearDownBlink releases it) ─
    this.tearDownBlink()
  }

  private tearDownBlink(): void {
    this.blinkActive = false
    this.blinkTargetingMs = 0
    this.hooks.setTimeScale(1)
    // Also reached from clear() and destroy(): never leave the cooldown held.
    this.hooks.releaseCooldown()

    this.hideChargeArt()
    if (this.blinkPointerHandler) {
      // If teleport was executed, .once() already removed this; .off() is a no-op.
      this.scene.input.off("pointerdown", this.blinkPointerHandler)
      this.blinkPointerHandler = null
    }
  }

  // ── VFX helpers ─────────────────────────────────────────────────────────────

  private hideChargeArt(): void {
    this.circle.setVisible(false)
    this.bolts.clear()
  }

  // Drawn once at construction; the cast only places, scales and fades it.
  private drawCircle(g: Phaser.GameObjects.Graphics): void {
    g.lineStyle(3, BLINK_CIRCLE_TINT, 0.9)
    g.strokeCircle(0, 0, BLINK_AURA_RADIUS)
    g.lineStyle(1.5, BLINK_CIRCLE_RING_TINT, 0.45)
    g.strokeCircle(0, 0, BLINK_AURA_RADIUS + 12)
    g.fillStyle(BLINK_CIRCLE_TINT, 0.06)
    g.fillCircle(0, 0, BLINK_AURA_RADIUS)
  }

  private drawDepartureFlash(g: Phaser.GameObjects.Graphics): void {
    g.fillStyle(BLINK_DEPARTURE_TINT, 0.3)
    g.fillCircle(0, 0, BLINK_AURA_RADIUS * 1.6)
    g.lineStyle(4, 0xd8b8ff, 1)
    g.strokeCircle(0, 0, BLINK_AURA_RADIUS * 1.6)
  }
}
