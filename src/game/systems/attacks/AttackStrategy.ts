import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Targetable } from "@/game/systems/CombatSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { WeaponType } from "@/types/item"
import type { Rng } from "@/data/rng"
import type { BasicAttackStats } from "@/data/basicAttack.config"

/**
 * Where a beam starts, read again every frame so the beam follows a moving source (feature 018
 * T020). `Player` satisfies it.
 */
export interface BeamAnchor {
  /** Writes the current start point into `out`. False when unavailable (`out` is left alone). */
  writeBeamStart(out: { x: number; y: number }): boolean
}

/**
 * The visuals of the staff's lightning (feature 018, contracts/lightning-effects.md). A narrow
 * seam so the attack can be tested with a stub; the scene passes its LightningEffectSystem. Both
 * calls return false when the visual was skipped (pool full, beam too short); the caller ignores
 * that, because damage is already applied.
 */
export interface LightningEffects {
  /**
   * Shows one beam from (x1, y1) to (x2, y2). With an anchor, the start follows it on every update
   * while the beam plays; the end stays fixed.
   */
  playBeam(x1: number, y1: number, x2: number, y2: number, anchor?: BeamAnchor): boolean
  /** Shows one impact halo at (x, y). */
  playHalo(x: number, y: number): boolean
}

/**
 * Per-frame execution context handed to every {@link AttackStrategy}.
 *
 * The context is owned by {@link BasicAttackSystem}. Strategies must not retain references to it
 * between calls, with one exception: a deferred release (the bow's arrows leave after the kick's
 * delay) may keep the context in its timer callback, provided the strategy implements
 * {@link AttackStrategy.cancelPending} so the owner can remove the timer when combat ends, and the
 * callback checks {@link AttackContext.isDisabled} before it acts. Mutating `stats` is
 * allowed only via `applySynergy()` on the owning system; per-frame logic
 * should treat the block as read-only.
 */
export interface AttackContext {
  readonly scene: Phaser.Scene
  readonly player: Player
  readonly enemies: EnemyPool
  readonly projectiles: ProjectilePool
  readonly bosses?: { allBosses: readonly Targetable[] }
  readonly stats: BasicAttackStats
  /** The run's combat stream (crit rolls). */
  readonly random: Rng
  /** Reports a lethal enemy hit so RunScene can fire death VFX, gold, XP, drops. */
  readonly onEnemyKilled: (enemy: Enemy) => void
  /** Reports a lethal boss hit so RunScene can drop a chest and route loot. */
  readonly onBossKilled: (boss: Boss) => void
  /**
   * Called for every damage application so RunScene can spawn a floating
   * damage number at the struck entity's world position.
   * Optional — callers that route damage through wireOverlaps (projectile
   * hits) handle the spawn there instead.
   */
  readonly onDamageDealt?: (x: number, y: number, amount: number, isCrit: boolean) => void
  /**
   * True once the owning system was disabled (combat ended). A deferred release that finds it set
   * must do nothing, even if its timer could not be removed.
   */
  readonly isDisabled?: () => boolean
  /** The staff's lightning visuals (feature 018). Absent: no visuals, damage unaffected. */
  readonly lightning?: LightningEffects
}

/**
 * Modular Basic Attack contract. The Strategy Pattern decouples
 * RunScene's update loop from any specific weapon family — adding a new
 * archetype is a single `implements AttackStrategy` away.
 *
 * Implementations must never iterate the full enemy list naively; use
 * {@link nearest} or a squared-range early-exit so heavy combat stays in budget.
 */
export interface AttackStrategy {
  readonly weaponType: WeaponType
  /** Fired by BasicAttackSystem when the cooldown timer expires. */
  execute(ctx: AttackContext): void
  /**
   * Removes any deferred release this strategy queued (a timer on the scene clock). Called when
   * combat ends: victory, or the hero's death.
   */
  cancelPending?(): void
}
