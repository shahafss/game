import type { HitTarget } from "@/game/entities/HitListener"
import { lifestealHeal, rollFreeze } from "@/data/itemOptions.rules"
import type { Rng } from "@/data/rng"
import { NO_RUN_EFFECTS } from "@/types/character"
import type { RunEffects } from "@/types/character"

/** What lifesteal needs from the hero. */
export interface HealTarget {
  heal(amount: number): boolean
}

export interface HitEffectsOptions {
  player: HealTarget
  /** The run's `effects` stream: the only source of freeze draws. */
  random: Rng
  /** Called after a heal changed the hero's HP; the scene throttles the bridge event. */
  onHealed: () => void
}

// Guards the sum of fractions against binary rounding, so 0.3 + 0.4 + 0.3 counts as 1.
const HEAL_EPSILON = 1e-9

/**
 * Lifesteal and freeze, applied from the hit listener of every Enemy and Boss. The rules are the
 * pure functions in itemOptions.rules.ts. Holds only numbers and the references it got at
 * construction: `onHit` creates no array or object.
 */
export class HitEffects {
  private readonly player: HealTarget
  private readonly random: Rng
  private readonly onHealed: () => void
  private lifesteal = 0
  private freezeChance = 0
  private healCarry = 0

  constructor(options: HitEffectsOptions) {
    this.player = options.player
    this.random = options.random
    this.onHealed = options.onHealed
  }

  /** Takes the hero's effects; read again when the loadout changes before the run starts. */
  setEffects(effects: RunEffects = NO_RUN_EFFECTS): void {
    this.lifesteal = effects.lifesteal
    this.freezeChance = effects.freezeChance
  }

  /** The hit listener: pass `hitEffects.onHit` bound once (see `listener`). */
  onHit(target: HitTarget, damageDealt: number): void {
    if (this.lifesteal > 0) this.stealLife(damageDealt)
    // A boss draws no roll; with no chance rollFreeze draws nothing either.
    if (target.freezable && rollFreeze(this.random, this.freezeChance)) target.freeze()
  }

  /** `onHit` as a stable function reference for `setHitListener`. */
  readonly listener = (target: HitTarget, damageDealt: number): void => {
    this.onHit(target, damageDealt)
  }

  private stealLife(damageDealt: number): void {
    this.healCarry += lifestealHeal(damageDealt, this.lifesteal)
    const wholePoints = Math.floor(this.healCarry + HEAL_EPSILON)
    if (wholePoints <= 0) return
    this.healCarry = Math.max(0, this.healCarry - wholePoints)
    if (this.player.heal(wholePoints)) this.onHealed()
  }
}
