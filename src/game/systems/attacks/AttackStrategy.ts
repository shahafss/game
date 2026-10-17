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
 * Per-frame execution context handed to every {@link AttackStrategy}.
 *
 * The context is owned by {@link BasicAttackSystem} and reused across ticks —
 * strategies must not retain references between calls. Mutating `stats` is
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
}
