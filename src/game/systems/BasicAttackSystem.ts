import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Targetable } from "@/game/systems/CombatSystem"
import type { WeaponType } from "@/types/item"
import type { EquippedWeaponInfo } from "@/types/events"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import { cloneBasicAttackStats } from "@/data/basicAttack.config"
import type {
  AttackContext,
  AttackStrategy,
  HitSplashEffects,
  LightningEffects,
  SwordSlashEffects,
} from "@/game/systems/attacks/AttackStrategy"
import { ProjectileAttack } from "@/game/systems/attacks/ProjectileAttack"
import type { Rng } from "@/data/rng"
import { MeleeCleave } from "@/game/systems/attacks/MeleeCleave"
import { HitscanLightning } from "@/game/systems/attacks/HitscanLightning"
import { applyHeroWeaponSynergy } from "@/game/systems/HeroWeaponSynergy"

export interface BasicAttackContext {
  scene: Phaser.Scene
  player: Player
  enemies: EnemyPool
  projectiles: ProjectilePool
  bosses?: { allBosses: readonly Targetable[] }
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
  /**
   * True while basic attacks must not start (feature 027: the Arrow Storm's bow is out of the
   * Archer's hands). The cooldown still fills, up to one attack's worth.
   */
  isSuppressed?: () => boolean
}

/**
 * Owns the player's modular Basic Attack — the always-on, weapon-driven
 * auto-attack that replaces the legacy hard-coded "base_arrow" emitter.
 *
 * Lifecycle:
 *   1. RunScene constructs an instance with the cmd:start-run weapon info
 *      (the seed is resolved by Vue from the equipped weapon and sent on cmd:start-run).
 *   2. Hero-weapon synergy is applied once — changes only the BasicAttackStats
 *      block (pierce, count, range) and never a player stat (FR-015).
 *   3. RunScene calls `update(deltaMs)` every frame; the system gates on
 *      cooldown and delegates to the resolved {@link AttackStrategy}.
 *
 * Cooldown scaling mirrors CombatSystem: effective = baseCooldown / attackSpeed.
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

    const synergyLabel = applyHeroWeaponSynergy(ctx.player.heroId, this.weaponType, this.stats)
    if (synergyLabel !== null) {
      console.log(`[BasicAttack] Synergy active — ${synergyLabel}`)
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

    this.cooldownAccMs -= effective
    if (this.cooldownAccMs > effective) {
      // Cap the carry-over so a long pause/teardown can't fire a burst.
      this.cooldownAccMs = effective
    }

    const attackCtx: AttackContext = {
      scene: this.ctx.scene,
      player: this.ctx.player,
      enemies: this.ctx.enemies,
      projectiles: this.ctx.projectiles,
      bosses: this.ctx.bosses,
      stats: this.stats,
      random: this.ctx.random,
      onEnemyKilled: this.ctx.onEnemyKilled,
      onBossKilled: this.ctx.onBossKilled,
      onDamageDealt: this.ctx.onDamageDealt,
      lightning: this.ctx.lightning,
      slashes: this.ctx.slashes,
      hitSparks: this.ctx.hitSparks,
      isDisabled: this.isDisabledFn,
    }
    this.strategy.execute(attackCtx)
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
