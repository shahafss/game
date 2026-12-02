import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { LockableTarget } from "@/game/util/math"
import type { WeaponType } from "@/types/item"
import type { EquippedWeaponInfo } from "@/types/events"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import { cloneBasicAttackStats } from "@/data/basicAttack.config"
import { cooldownAfterAttempt } from "@/data/basicAttack.rules"
import { shapeLevel } from "@/data/basicAttackCards.config"
import type {
  AttackContext,
  AttackStrategy,
  HitSplashEffects,
  LightningEffects,
  SwordSlashEffects,
  VolleyTrailEffects,
} from "@/game/systems/attacks/AttackStrategy"
import { ProjectileAttack } from "@/game/systems/attacks/ProjectileAttack"
import type { Rng } from "@/data/rng"
import { MeleeCleave } from "@/game/systems/attacks/MeleeCleave"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"

export interface BasicAttackContext {
  scene: Phaser.Scene
  player: Player
  enemies: EnemyPool
  projectiles: ProjectilePool
  /** Passed straight into the AttackContext (feature 040 Revision 3: LockableTarget). */
  bosses?: { allBosses: readonly LockableTarget[] }
  onEnemyKilled: (enemy: Enemy) => void
  onBossKilled: (boss: Boss) => void
  /** The run's combat stream, forwarded to the strategies for crit rolls. */
  random: Rng
  /** Forwarded to strategies that resolve damage directly (melee, hitscan). */
  onDamageDealt?: (x: number, y: number, amount: number, isCrit: boolean) => void
  /** Forwarded to the staff strategy: the lightning beams and halos (feature 018). */
  lightning?: LightningEffects
  /** Forwarded to the sword strategy: its fire slash (feature 023). */
  slashes?: SwordSlashEffects
  /** Forwarded to the sword strategy: the blood splash on a hit (feature 023). */
  hitSparks?: HitSplashEffects
  /** Forwarded to the bow strategy: the Hunter's Volley trails (feature 040 Revision 1). */
  volleyTrails?: VolleyTrailEffects
  /**
   * True while basic attacks must not start (feature 027: the Arrow Storm's bow is out of the
   * Archer's hands). The cooldown still fills, up to one attack's worth.
   */
  isSuppressed?: () => boolean
  /**
   * The level of the run's basic-attack card (feature 040): RunScene reads the director's
   * `basicCardLevel`. Absent: level 1 (the plain attack).
   */
  cardLevel?: () => number
}

/**
 * Owns the player's modular Basic Attack — the always-on, weapon-driven
 * auto-attack that replaces the legacy hard-coded "base_arrow" emitter.
 *
 * Lifecycle:
 *   1. RunScene constructs an instance with the cmd:start-run weapon info
 *      (the seed is resolved by Vue from the equipped weapon and sent on cmd:start-run).
 *   2. RunScene calls `update(deltaMs)` every frame; the system gates on
 *      cooldown and delegates to the resolved {@link AttackStrategy}.
 *
 * Cooldown scaling: effective = baseCooldown / attackSpeed.
 *
 * A bow or staff with no target in range keeps its attack ready: it attacks on the first update an
 * enemy is in range, and at most one attack is held (feature 036). The sword and fists always
 * attack, so their timing is unchanged.
 */
export class BasicAttackSystem {
  private readonly ctx: BasicAttackContext
  private readonly strategy: AttackStrategy
  private readonly stats: BasicAttackStats
  private readonly weaponType: WeaponType
  private cooldownAccMs = 0
  private disabled = false
  /** Whether the last update was suppressed: the first suppressed one cancels queued shots. */
  private wasSuppressed = false
  private readonly isDisabledFn = (): boolean => this.disabled
  /** The card level the strategies read: the context's getter clamped to 1..5; 1 for the fists. */
  private readonly cardLevelFn = (): number =>
    this.weaponType === "none" ? 1 : shapeLevel(this.ctx.cardLevel?.() ?? 1)
  /** Built once: every member is fixed for the system's life, so an attempt allocates nothing. */
  private readonly attackCtx: AttackContext

  constructor(weaponInfo: EquippedWeaponInfo, ctx: BasicAttackContext) {
    this.ctx = ctx
    this.weaponType = weaponInfo.weaponType
    this.stats = cloneBasicAttackStats(this.weaponType)
    // Honour the bridge-supplied cooldown/range overrides so a future update
    // (e.g. modifier rolls on the equipped weapon) flows through without
    // touching this file.
    this.stats.cooldownMs = weaponInfo.cooldown
    this.stats.range = weaponInfo.range
    this.strategy = makeStrategy(this.weaponType)
    this.attackCtx = {
      scene: ctx.scene,
      player: ctx.player,
      enemies: ctx.enemies,
      projectiles: ctx.projectiles,
      bosses: ctx.bosses,
      stats: this.stats,
      cardLevel: this.cardLevelFn,
      random: ctx.random,
      onEnemyKilled: ctx.onEnemyKilled,
      onBossKilled: ctx.onBossKilled,
      onDamageDealt: ctx.onDamageDealt,
      lightning: ctx.lightning,
      slashes: ctx.slashes,
      hitSparks: ctx.hitSparks,
      volleyTrails: ctx.volleyTrails,
      isDisabled: this.isDisabledFn,
    }
  }

  update(deltaMs: number): void {
    if (this.disabled) return
    const { player } = this.ctx
    this.cooldownAccMs += deltaMs
    const effective = this.stats.cooldownMs / Math.max(0.1, player.attackSpeed)

    const suppressed = this.ctx.isSuppressed?.() ?? false
    if (suppressed) {
      // A bow shot queued just before the suppression would otherwise fire while the bow is out.
      if (!this.wasSuppressed) this.cancelPending()
      this.wasSuppressed = true
      if (this.cooldownAccMs > effective) this.cooldownAccMs = effective
      return
    }
    this.wasSuppressed = false

    if (this.cooldownAccMs < effective) return

    // A bow or staff with no target reports false and keeps its attack ready (feature 036).
    const attacked = this.strategy.execute(this.attackCtx)
    this.cooldownAccMs = cooldownAfterAttempt(this.cooldownAccMs, effective, attacked)
  }

  /**
   * Removes the strategy's deferred releases (the bow's queued arrows). Combat ended: a queued
   * shot must not fire in a scene that no longer updates projectiles.
   */
  cancelPending(): void {
    this.strategy.cancelPending?.()
  }

  /** Combat is over (victory, death): cancels what is queued and starts no further attack. */
  disable(): void {
    this.disabled = true
    this.cancelPending()
  }

  reset(): void {
    this.cooldownAccMs = 0
  }

  getWeaponType(): WeaponType {
    return this.weaponType
  }
}

const makeStrategy = (weaponType: WeaponType): AttackStrategy => {
  switch (weaponType) {
    case "bow":
      return new ProjectileAttack()
    case "staff":
      return new HitscanLightning()
    case "sword":
      return new MeleeCleave("sword")
    case "none":
      return new MeleeCleave("none")
  }
}
