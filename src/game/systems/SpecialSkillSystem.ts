import * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"
import { getHeroConfig } from "@/data/heroes.config"
import { SkillCooldown } from "@/game/systems/SkillCooldown"
import { effectiveSkillCooldownMs } from "@/data/itemOptions.rules"
import { pickAutoBlinkTarget } from "@/game/util/pickAutoBlinkTarget"
import type { Player } from "@/game/entities/Player"
import type { Enemy } from "@/game/entities/Enemy"
import type { Rng } from "@/data/rng"
import { pushOutOfObstacles } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"

// ── Warrior: Titan's Cleave ───────────────────────────────────────────────────
const CLEAVE_RADIUS = 220
const CLEAVE_RADIUS_SQ = CLEAVE_RADIUS * CLEAVE_RADIUS
const CLEAVE_DAMAGE_MULT = 3.5
const CLEAVE_KNOCKBACK = 500
const CLEAVE_VFX_DURATION = 380

// ── Archer: Arrow Storm ───────────────────────────────────────────────────────
const STORM_ARROWS_PER_VOLLEY = 12
const STORM_VOLLEYS = 3
const STORM_VOLLEY_DELAY_MS = 160
const STORM_DAMAGE_MULT = 0.55
const STORM_SPEED = 480
const STORM_RANGE_MS = 1_600
const STORM_PIERCE = 2

// ── Mage: Void Blink ──────────────────────────────────────────────────────────
const BLINK_TIME_SCALE = 0.2
const BLINK_BLAST_RADIUS = 200
const BLINK_BLAST_RADIUS_SQ = BLINK_BLAST_RADIUS * BLINK_BLAST_RADIUS
const BLINK_DAMAGE_MULT = 4.0
const BLINK_AURA_TINT = 0xa560ff
const BLINK_AURA_RADIUS = 52
const WORLD_CLAMP = 1450
/** FR-020: targeting lasts at most this much play time, then the Mage blinks automatically. */
const BLINK_TARGETING_LIMIT_MS = 2_000
/** FR-020: the automatic blink lands at least this far from the hero (when the view allows it). */
const BLINK_AUTO_MIN_DISTANCE = 200
/** FR-020: the automatic blink stays this far inside the visible view. */
const BLINK_AUTO_VIEW_MARGIN = 24
/** FR-020: the aura ring shrinks from 1 to this scale over the targeting window. */
const BLINK_AURA_MIN_SCALE = 0.25

// ── Cooldown ──────────────────────────────────────────────────────────────────
const DEFAULT_COOLDOWN_MS = 5_000
/** Minimum cooldown progress between two `run:special-cooldown` progress events. */
const COOLDOWN_EMIT_INTERVAL_MS = 100

interface RunCallbacks {
  onEnemyKilled: (enemy: Enemy) => void
}

export class SpecialSkillSystem {
  private readonly scene: Phaser.Scene
  private readonly player: Player
  private readonly enemies: EnemyPool
  private readonly projectiles: ProjectilePool
  private readonly callbacks: RunCallbacks
  /** The run's skills stream (the auto-blink target). */
  private readonly random: Rng
  private cooldown: SkillCooldown
  /** The stage's obstacle field (feature 021); null = no obstacles, the blink lands as aimed. */
  private obstacles: ObstacleField | null = null
  /** Scratch point for the blink landing (no allocation). */
  private readonly landingScratch = { x: 0, y: 0 }

  /** Set by disable(): every later command is rejected (the run has ended). */
  private disabled = false
  /** Cooldown progress accumulated since the last `run:special-cooldown` emit. */
  private progressSinceEmitMs = 0

  /**
   * Applied to the delta passed into all RunScene systems.
   * 1.0 normally; 0.2 during Void Blink targeting mode.
   */
  timeScale = 1

  // ── Void Blink state ────────────────────────────────────────────────────────
  private blinkActive = false
  /** Play time (sum of raw update deltas) since targeting opened; reset by tearDownBlink(). */
  private blinkTargetingMs = 0
  private blinkAura: Phaser.GameObjects.Graphics | null = null
  private blinkAuraTween: Phaser.Tweens.Tween | null = null
  private blinkPointerHandler: ((ptr: Phaser.Input.Pointer) => void) | null = null
  private lastBlinkAimDownTime = -1

  constructor(
    scene: Phaser.Scene,
    player: Player,
    enemies: EnemyPool,
    projectiles: ProjectilePool,
    callbacks: RunCallbacks,
    random: Rng,
    skillCooldownReduction = 0
  ) {
    this.scene = scene
    this.player = player
    this.enemies = enemies
    this.projectiles = projectiles
    this.callbacks = callbacks
    this.random = random
    this.cooldown = this.buildCooldown(skillCooldownReduction)
  }

  /** True while the Void Blink is aiming (the next press picks its target). */
  get isAimingBlink(): boolean {
    return this.blinkActive
  }

  /**
   * The `downTime` of the press that aimed the last Blink (-1 before any). The ground tooltip
   * ignores that press whichever `pointerdown` handler runs first.
   */
  get blinkAimDownTime(): number {
    return this.lastBlinkAimDownTime
  }

  /** Takes the stage's obstacle field (RunScene; null on shutdown and for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /**
   * Takes a new cooldown reduction (the loadout's effects can arrive after the scene is built).
   * Only valid before the run starts, while the skill is ready: it replaces the cooldown.
   */
  setCooldownReduction(skillCooldownReduction: number): void {
    this.cooldown = this.buildCooldown(skillCooldownReduction)
  }

  private buildCooldown(skillCooldownReduction: number): SkillCooldown {
    const baseMs = getHeroConfig(this.player.heroId)?.specialSkill.cooldownMs ?? DEFAULT_COOLDOWN_MS
    return new SkillCooldown(effectiveSkillCooldownMs(baseMs, skillCooldownReduction))
  }

  /**
   * Register the bridge listener. Returns the unsub fn for RunScene.unsubs.
   * The game is the authority: a request is rejected (no state change, no event) when the
   * system is disabled, the scene is not active, Void Blink targeting is open, or the
   * cooldown is running or held.
   */
  wireCommand(): () => void {
    return phaserBridge.on("cmd:use-special-skill", () => {
      if (this.disabled) return
      if (!this.scene.scene.isActive()) return
      if (this.blinkActive) return
      if (!this.cooldown.tryActivate()) return

      const heroId = this.player.heroId
      if (heroId === "warrior") this.titansCleave()
      else if (heroId === "archer") this.arrowStorm()
      else if (heroId === "mage") {
        // The Mage's cooldown stays full until the blink fires (hold, then count).
        this.cooldown.hold()
        this.voidBlink()
      }
      this.progressSinceEmitMs = 0
      this.emitCooldownNow()
    })
  }

  /** Rejects every later command. Called by RunScene.endRun() before the queued scene pause. */
  disable(): void {
    this.disabled = true
  }

  /** Emits `run:special-cooldown` with the current state (one small payload per emit, <= 10 Hz). */
  emitCooldownNow(): void {
    phaserBridge.emit("run:special-cooldown", {
      remainingMs: this.cooldown.remainingMs,
      cooldownMs: this.cooldown.cooldownMs,
    })
  }

  /**
   * Called every active frame from RunScene.update() with the RAW frame delta (play time, not
   * the slowed Void Blink delta) — AFTER enemies.update() and projectiles.update() so our
   * velocity override wins for this tick.
   *
   * Advances the cooldown and emits `run:special-cooldown` at most once per
   * COOLDOWN_EMIT_INTERVAL_MS of cooldown progress, and exactly once on reaching 0.
   * Allocation-free except for the payload of an emit and the one-off automatic blink.
   *
   * During Void Blink:
   *   - Counts the targeting time. At BLINK_TARGETING_LIMIT_MS without a tap, the Mage blinks
   *     automatically (FR-020) and this method returns, so the velocity scaling below does not
   *     run on a frame after the blink has ended.
   *   - Keeps the aura ring glued to the player (even as they drift slowly) and shrinks it
   *     steadily from scale 1 to BLINK_AURA_MIN_SCALE as the time runs out.
   *   - Applies BLINK_TIME_SCALE multiplier to every live enemy body velocity.
   *     enemies.update() calls body.setVelocity(full) each frame via trackTarget;
   *     we immediately scale it back to 20% so Phaser's physics integration
   *     gives 20% movement distance for the actual frame delta.
   *   - Same treatment for in-flight projectile bodies.
   */
  update(deltaMs: number): void {
    this.advanceCooldown(deltaMs)
    if (!this.blinkActive) return

    if (deltaMs > 0) this.blinkTargetingMs += deltaMs
    if (this.blinkTargetingMs >= BLINK_TARGETING_LIMIT_MS) {
      this.autoBlink()
      return
    }

    if (this.blinkAura) {
      this.blinkAura.setPosition(this.player.container.x, this.player.container.y)
      const remainingFraction = 1 - this.blinkTargetingMs / BLINK_TARGETING_LIMIT_MS
      this.blinkAura.setScale(
        Math.max(
          BLINK_AURA_MIN_SCALE,
          BLINK_AURA_MIN_SCALE + (1 - BLINK_AURA_MIN_SCALE) * remainingFraction
        )
      )
    }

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

  private advanceCooldown(deltaMs: number): void {
    if (this.cooldown.isReady || this.cooldown.isHeld || !(deltaMs > 0)) return

    this.cooldown.update(deltaMs)
    this.progressSinceEmitMs += deltaMs
    if (this.cooldown.isReady || this.progressSinceEmitMs >= COOLDOWN_EMIT_INTERVAL_MS) {
      this.progressSinceEmitMs = 0
      this.emitCooldownNow()
    }
  }

  // ── Warrior: Titan's Cleave ─────────────────────────────────────────────────

  /**
   * 360° AoE melee sweep at CLEAVE_RADIUS. Every enemy inside is:
   *   1. Hit for CLEAVE_DAMAGE_MULT × player.atk.
   *   2. Knocked away from the player at CLEAVE_KNOCKBACK velocity.
   * Killed enemies are routed through the RunScene callback so death
   * particles, XP gems, and gold accounting all fire normally.
   */
  private titansCleave(): void {
    const px = this.player.container.x
    const py = this.player.container.y
    const damage = Math.round(this.player.atk * CLEAVE_DAMAGE_MULT)

    const killed: Enemy[] = []
    for (const enemy of this.enemies.all) {
      if (!enemy.alive) continue
      const dx = enemy.sprite.x - px
      const dy = enemy.sprite.y - py
      if (dx * dx + dy * dy > CLEAVE_RADIUS_SQ) continue

      const len = Math.sqrt(dx * dx + dy * dy) || 1
      const body = enemy.sprite.body as Phaser.Physics.Arcade.Body
      body.setVelocity((dx / len) * CLEAVE_KNOCKBACK, (dy / len) * CLEAVE_KNOCKBACK)

      if (enemy.applyDamage(damage)) killed.push(enemy)
    }

    this.playCleaveVfx(px, py)

    // Process kills after iteration to avoid modifying pool mid-loop
    for (const e of killed) this.callbacks.onEnemyKilled(e)
  }

  private playCleaveVfx(x: number, y: number): void {
    const g = this.scene.add.graphics()
    g.setDepth(12)
    g.setPosition(x, y)

    g.fillStyle(0xd4842a, 0.18)
    g.fillCircle(0, 0, CLEAVE_RADIUS)
    g.lineStyle(6, 0xd4842a, 1)
    g.strokeCircle(0, 0, CLEAVE_RADIUS)
    g.lineStyle(2, 0xffe0a0, 0.7)
    g.strokeCircle(0, 0, CLEAVE_RADIUS + 14)

    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.28,
      scaleY: 1.28,
      duration: CLEAVE_VFX_DURATION,
      ease: "Power2.Out",
      onComplete: () => g.destroy(),
    })
  }

  // ── Archer: Arrow Storm ─────────────────────────────────────────────────────

  /**
   * Three rapid-fire 360° arrow barrages, STORM_VOLLEY_DELAY_MS apart.
   * Odd volleys are rotated by half a step to avoid perfect overlap between
   * bursts. All arrows are standard pooled projectiles with STORM_PIERCE
   * pierces — RunScene's existing overlap system handles enemy hits.
   */
  private arrowStorm(): void {
    const px = this.player.container.x
    const py = this.player.container.y
    const damage = Math.round(this.player.atk * STORM_DAMAGE_MULT)

    for (let volley = 0; volley < STORM_VOLLEYS; volley++) {
      const angleOffset = volley % 2 === 1 ? Math.PI / STORM_ARROWS_PER_VOLLEY : 0

      this.scene.time.delayedCall(volley * STORM_VOLLEY_DELAY_MS, () => {
        // A volley that was still queued when the run was won must not fire (and fly forever).
        if (this.disabled || !this.scene.scene.isActive()) return
        for (let i = 0; i < STORM_ARROWS_PER_VOLLEY; i++) {
          const angle = angleOffset + (i / STORM_ARROWS_PER_VOLLEY) * Math.PI * 2
          const proj = this.projectiles.acquire()
          if (!proj) return
          proj.fire({
            x: px,
            y: py,
            dirX: Math.cos(angle),
            dirY: Math.sin(angle),
            speed: STORM_SPEED,
            damage,
            crit: false,
            rangeMs: STORM_RANGE_MS,
            look: "arrow",
            piercesRemaining: STORM_PIERCE,
          })
        }
      })
    }
  }

  // ── Mage: Void Blink ────────────────────────────────────────────────────────

  private voidBlink(): void {
    if (this.blinkActive) return
    this.blinkActive = true
    this.timeScale = BLINK_TIME_SCALE
    this.enterBlinkTargetingMode()
  }

  /**
   * PHASE 1 — Targeting Mode.
   *
   * Time is slowed to BLINK_TIME_SCALE (0.2) via two mechanisms working in
   * concert:
   *   a) RunScene.update() multiplies its `delta` by `this.specialSkills.timeScale`
   *      before passing it to the player, enemy, projectile, and combat systems.
   *   b) SpecialSkillSystem.update() (called after enemies.update) multiplies
   *      every live physics body's current velocity by BLINK_TIME_SCALE each
   *      frame, overriding the full-speed setVelocity calls made by trackTarget.
   *
   * A pulsing purple aura ring is drawn around the player and tracked
   * frame-by-frame in update().
   *
   * A one-shot `scene.input.once('pointerdown', ...)` handler awaits the
   * player's tap/click to select a destination, then fires Phase 2. If no tap comes within
   * BLINK_TARGETING_LIMIT_MS of play time, update() fires Phase 2 at a random spot (FR-020).
   */
  private enterBlinkTargetingMode(): void {
    this.blinkAura = this.scene.add.graphics()
    this.blinkAura.setDepth(13)
    this.blinkAura.setPosition(this.player.container.x, this.player.container.y)
    this.drawBlinkAura(this.blinkAura)

    this.blinkAuraTween = this.scene.tweens.add({
      targets: this.blinkAura,
      alpha: { from: 0.35, to: 1 },
      duration: 480,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })

    this.blinkPointerHandler = (pointer: Phaser.Input.Pointer) => {
      this.lastBlinkAimDownTime = pointer.downTime
      this.executeVoidBlink(pointer.worldX, pointer.worldY)
    }
    this.scene.input.once("pointerdown", this.blinkPointerHandler)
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
   *  2. Flash the departure point (brief expanding ring at old position).
   *  3. Teleport: set container position → zero out the physics body velocity
   *     so there is no residual movement from the old trajectory.
   *  4. AoE energy blast: scan every alive enemy within BLINK_BLAST_RADIUS.
   *     Apply BLINK_DAMAGE_MULT × player.atk damage; lethally killed enemies
   *     are routed through onEnemyKilled for full accounting.
   *  5. Play the arrival ring VFX (dual expanding rings + inner flash).
   *  6. Restore time and tear down targeting state.
   */
  private executeVoidBlink(worldX: number, worldY: number): void {
    // The run ended (the hero died, the scene keeps running for the Died clip): the world is
    // stopped. Targeting is torn down so the slow-motion scale and the cooldown hold are released.
    if (this.disabled) {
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
    this.playBlinkDepartureVfx(this.player.container.x, this.player.container.y)

    // ── 3. Teleport ───────────────────────────────────────────────────────
    this.player.container.setPosition(targetX, targetY)
    const playerBody = this.player.container.body as Phaser.Physics.Arcade.Body
    playerBody.setVelocity(0, 0)

    // ── 4. AoE energy blast ───────────────────────────────────────────────
    const damage = Math.round(this.player.atk * BLINK_DAMAGE_MULT)
    const killed: Enemy[] = []

    for (const enemy of this.enemies.all) {
      if (!enemy.alive) continue
      const dx = enemy.sprite.x - targetX
      const dy = enemy.sprite.y - targetY
      if (dx * dx + dy * dy > BLINK_BLAST_RADIUS_SQ) continue
      if (enemy.applyDamage(damage)) killed.push(enemy)
    }

    // ── 5. Arrival VFX ────────────────────────────────────────────────────
    this.playBlinkArrivalVfx(targetX, targetY)

    for (const e of killed) this.callbacks.onEnemyKilled(e)

    // ── 6. Restore time and resume the cooldown (tearDownBlink releases it) ─
    this.tearDownBlink()
  }

  private tearDownBlink(): void {
    this.blinkActive = false
    this.blinkTargetingMs = 0
    this.timeScale = 1
    // Also reached from destroy(): never leave the cooldown held.
    this.cooldown.release()

    if (this.blinkAuraTween) {
      this.blinkAuraTween.stop()
      this.blinkAuraTween.remove()
      this.blinkAuraTween = null
    }
    if (this.blinkAura) {
      this.blinkAura.destroy()
      this.blinkAura = null
    }
    if (this.blinkPointerHandler) {
      // If teleport was executed, .once() already removed this; .off() is a no-op.
      this.scene.input.off("pointerdown", this.blinkPointerHandler)
      this.blinkPointerHandler = null
    }
  }

  // ── VFX helpers ─────────────────────────────────────────────────────────────

  private drawBlinkAura(g: Phaser.GameObjects.Graphics): void {
    g.lineStyle(3, BLINK_AURA_TINT, 0.9)
    g.strokeCircle(0, 0, BLINK_AURA_RADIUS)
    g.lineStyle(1.5, 0xd8b8ff, 0.45)
    g.strokeCircle(0, 0, BLINK_AURA_RADIUS + 12)
    g.fillStyle(BLINK_AURA_TINT, 0.06)
    g.fillCircle(0, 0, BLINK_AURA_RADIUS)
  }

  private playBlinkDepartureVfx(x: number, y: number): void {
    const g = this.scene.add.graphics()
    g.setDepth(12)
    g.setPosition(x, y)
    g.fillStyle(BLINK_AURA_TINT, 0.3)
    g.fillCircle(0, 0, BLINK_AURA_RADIUS * 1.6)
    g.lineStyle(4, 0xd8b8ff, 1)
    g.strokeCircle(0, 0, BLINK_AURA_RADIUS * 1.6)

    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.6,
      scaleY: 1.6,
      duration: 260,
      ease: "Power2.Out",
      onComplete: () => g.destroy(),
    })
  }

  private playBlinkArrivalVfx(x: number, y: number): void {
    // Outer blast ring — large, slow expand
    const outer = this.scene.add.graphics()
    outer.setDepth(12)
    outer.setPosition(x, y)
    outer.fillStyle(BLINK_AURA_TINT, 0.1)
    outer.fillCircle(0, 0, BLINK_BLAST_RADIUS)
    outer.lineStyle(5, BLINK_AURA_TINT, 1)
    outer.strokeCircle(0, 0, BLINK_BLAST_RADIUS)
    outer.lineStyle(2, 0xffffff, 0.55)
    outer.strokeCircle(0, 0, BLINK_BLAST_RADIUS + 18)

    // Inner flash — small, fast
    const inner = this.scene.add.graphics()
    inner.setDepth(13)
    inner.setPosition(x, y)
    inner.fillStyle(0xffffff, 0.65)
    inner.fillCircle(0, 0, 24)
    inner.fillStyle(BLINK_AURA_TINT, 0.5)
    inner.fillCircle(0, 0, 38)

    this.scene.tweens.add({
      targets: outer,
      alpha: 0,
      scaleX: 1.35,
      scaleY: 1.35,
      duration: 450,
      ease: "Power2.Out",
      onComplete: () => outer.destroy(),
    })
    this.scene.tweens.add({
      targets: inner,
      alpha: 0,
      scaleX: 2.8,
      scaleY: 2.8,
      duration: 280,
      ease: "Power3.Out",
      onComplete: () => inner.destroy(),
    })
  }

  /** Called from RunScene.shutdown() to cancel any in-progress blink. */
  destroy(): void {
    this.tearDownBlink()
  }
}
