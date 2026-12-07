import type * as Phaser from "phaser"
import { phaserBridge } from "@/game/PhaserBridge"
import { getHeroConfig } from "@/data/heroes.config"
import { SkillCooldown } from "@/game/systems/SkillCooldown"
import { effectiveSkillCooldownMs } from "@/data/itemOptions.rules"
import type { Player } from "@/game/entities/Player"
import type { Rng } from "@/data/rng"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import { ArrowStorm } from "@/game/systems/skills/ArrowStorm"
import { SkillHits } from "@/game/systems/skills/skillHits"
import type { SkillBosses, SkillCallbacks } from "@/game/systems/skills/skillHits"
import { TitansCleave } from "@/game/systems/skills/TitansCleave"
import { VoidBlink } from "@/game/systems/skills/VoidBlink"

// ── Cooldown ──────────────────────────────────────────────────────────────────
const DEFAULT_COOLDOWN_MS = 5_000
/** Minimum cooldown progress between two `run:special-cooldown` progress events. */
const COOLDOWN_EMIT_INTERVAL_MS = 100

/**
 * The hero's special skill: the command, the cooldown, the time scale and the getters. The skill
 * itself is one class per skill (feature 027, `src/game/systems/skills/`); only the hero's own is
 * built, so a run carries no objects of the other two.
 */
export class SpecialSkillSystem {
  private readonly scene: Phaser.Scene
  private readonly player: Player
  private readonly callbacks: SkillCallbacks
  private cooldown: SkillCooldown

  private readonly titansCleave: TitansCleave | null
  private readonly arrowStorm: ArrowStorm | null
  private readonly voidBlink: VoidBlink | null

  /** Set by disable(): every later command is rejected (the run has ended). */
  private disabled = false
  /** Cooldown progress accumulated since the last `run:special-cooldown` emit. */
  private progressSinceEmitMs = 0

  /**
   * The Void Blink's time scale: 1.0 normally; 0.2 during Void Blink targeting mode. RunScene keeps
   * its own copy through `onTimeScaleChange` (feature 039) and scales the run's game time with it.
   */
  timeScale = 1

  constructor(
    scene: Phaser.Scene,
    player: Player,
    enemies: EnemyPool,
    bosses: SkillBosses,
    projectiles: ProjectilePool,
    callbacks: SkillCallbacks,
    random: Rng,
    skillCooldownReduction = 0,
    /**
     * Feature 039 (research R4): hears every change of `timeScale` (Blink start → 0.2; blink,
     * auto-blink or a clear() while aiming → 1), so the scene's game time, tweens and sprite
     * animations follow it. Not part of the shared SkillCallbacks.
     */
    onTimeScaleChange?: (scale: number) => void
  ) {
    this.scene = scene
    this.player = player
    this.callbacks = callbacks
    this.cooldown = this.buildCooldown(skillCooldownReduction)

    const heroId = player.heroId
    // The Cleave and the Blink hit an area; the Archer's arrows hit as projectiles (RunScene rolls
    // their crits on the combat stream, feature 036) and her spinning bow hits what it touches.
    const buildHits = (): SkillHits =>
      new SkillHits(player, enemies, bosses, this.callbacks, random)
    this.titansCleave = heroId === "warrior" ? new TitansCleave(scene, player, buildHits()) : null
    this.arrowStorm =
      heroId === "archer" ? new ArrowStorm(player, projectiles, buildHits()) : null
    this.voidBlink =
      heroId === "mage"
        ? new VoidBlink(scene, player, buildHits(), random, {
            setTimeScale: (scale) => {
              // Only a real change goes out: tearDownBlink() sets 1 on every clear(), with or
              // without an open Blink.
              if (scale === this.timeScale) return
              this.timeScale = scale
              onTimeScaleChange?.(scale)
            },
            releaseCooldown: () => this.cooldown.release(),
            isDisabled: () => this.disabled,
          })
        : null
  }

  /** True while the Void Blink is aiming (the next press picks its target). */
  get isAimingBlink(): boolean {
    return this.voidBlink?.isAiming ?? false
  }

  /**
   * The `downTime` of the press that aimed the last Blink (-1 before any). The ground tooltip
   * ignores that press whichever `pointerdown` handler runs first.
   */
  get blinkAimDownTime(): number {
    return this.voidBlink?.aimDownTime ?? -1
  }

  /** True while the Mage's blink landing shield is up: he takes no damage (FR-015a). */
  get isHeroShielded(): boolean {
    return this.voidBlink?.isShielded ?? false
  }

  /** True while the Storm's bow is out of the Archer's hands. */
  get isWeaponOut(): boolean {
    return this.arrowStorm?.isWeaponOut ?? false
  }

  /** Takes the stage's obstacle field (RunScene; null on shutdown and for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.voidBlink?.setObstacles(field)
  }

  /**
   * Takes a new cooldown reduction (the loadout's effects can arrive after the scene is built).
   * Only valid before the run starts, while the skill is ready: it replaces the cooldown.
   */
  setCooldownReduction(skillCooldownReduction: number): void {
    this.cooldown = this.buildCooldown(skillCooldownReduction)
  }

  /**
   * The remaining cooldown for a run save (feature 038): the full cooldown while the Mage's Void
   * Blink target is held (the target itself is not saved), else what is left.
   */
  get savedCooldownMs(): number {
    return this.cooldown.isHeld ? this.cooldown.cooldownMs : this.cooldown.remainingMs
  }

  /** Puts a saved cooldown back; the next `emitCooldownNow()` reports it. */
  restoreCooldown(remainingMs: number): void {
    this.cooldown.restore(remainingMs)
    this.progressSinceEmitMs = 0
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
      if (this.voidBlink?.isAiming) return
      if (!this.cooldown.tryActivate()) return

      if (this.titansCleave) this.titansCleave.start()
      else if (this.arrowStorm) this.arrowStorm.start()
      else if (this.voidBlink) {
        // The Mage's cooldown stays full until the blink fires (hold, then count).
        this.cooldown.hold()
        this.voidBlink.start()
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
   * the slowed Void Blink delta).
   *
   * Advances the cooldown and emits `run:special-cooldown` at most once per
   * COOLDOWN_EMIT_INTERVAL_MS of cooldown progress, and exactly once on reaching 0, then steps
   * the hero's skill. Allocation-free except for the payload of an emit and the one-off automatic
   * blink.
   */
  update(deltaMs: number): void {
    this.advanceCooldown(deltaMs)
    // The Blink counts the raw play time; the other skills follow the game speed.
    this.voidBlink?.update(deltaMs)
    this.titansCleave?.update(deltaMs * this.timeScale)
    this.arrowStorm?.update(deltaMs * this.timeScale)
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

  /**
   * Clears the active skill: no damage, arrow or art after it (FR-026). An open Blink is torn down
   * (time scale back to 1, cooldown hold released, tap handler off) and a Storm in flight brings the
   * bow back and fires no more. Safe to call more than once.
   */
  clear(): void {
    this.titansCleave?.clear()
    this.arrowStorm?.clear()
    this.voidBlink?.clear()
  }

  /** Called from RunScene.shutdown(): clears the skill, then destroys what it built. */
  destroy(): void {
    this.clear()
    this.titansCleave?.destroy()
    this.arrowStorm?.destroy()
    this.voidBlink?.destroy()
  }
}
