import type { ActiveSkill, ActiveSkillContext } from "@/game/systems/ActiveSkillSystem"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile, ProjectileFireOptions } from "@/game/entities/Projectile"
import { TWIN_FANG_LEVELS } from "@/data/activeSkills.config"
import type { TwinFangLevel } from "@/data/activeSkills.config"
import {
  ActiveCooldown,
  dealProjectileDamage,
  findAimTarget,
  fireVolley,
} from "@/game/systems/actives/activeHelpers"

/**
 * Twin Fang -> Blade Fury (feature 028, research R5): a fan of daggers at the nearest target. The
 * daggers are pooled "pierce" projectiles; each hit is resolved here (one crit roll per target,
 * FR-009). Blade Fury (level 5) flies 7 daggers in a narrow fan that pierce twice, so a lone
 * target takes three of them (FR-011).
 */
export class TwinFang implements ActiveSkill {
  readonly id = "twin_fang"
  private readonly context: ActiveSkillContext
  private readonly cooldown = new ActiveCooldown()
  private config: TwinFangLevel = TWIN_FANG_LEVELS[0]
  /** One options object, refilled for every volley and dagger (no literal per cast). */
  private readonly fireOptions: ProjectileFireOptions = {
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    speed: 0,
    damage: 0,
    rangeMs: 0,
    look: "dagger",
    mode: "pierce",
    activeSkill: this,
    damageMultiplier: 0,
    piercesRemaining: 0,
    sizePx: 0,
  }

  constructor(context: ActiveSkillContext) {
    this.context = context
  }

  setLevel(level: number): void {
    const config = TWIN_FANG_LEVELS[Math.min(TWIN_FANG_LEVELS.length, Math.max(1, level)) - 1]
    this.config = config
    const options = this.fireOptions
    options.look = config.look
    options.speed = config.speed
    options.rangeMs = config.rangeMs
    options.piercesRemaining = config.pierces
    options.damageMultiplier = config.multiplier
    options.sizePx = config.lengthPx
  }

  update(deltaMs: number, cooldownFactor: number): void {
    const periodMs = this.config.cooldownMs * cooldownFactor
    if (!this.cooldown.advance(deltaMs, periodMs)) return
    const target = findAimTarget(this.context)
    if (!target) {
      this.cooldown.keepReady(periodMs)
      return
    }
    const origin = this.context.player.container
    const baseAngle = Math.atan2(target.sprite.y - origin.y, target.sprite.x - origin.x)
    fireVolley(
      this.context,
      this.fireOptions,
      origin.x,
      origin.y,
      baseAngle,
      this.config.count,
      this.config.spreadDeg
    )
    this.cooldown.spend(periodMs)
  }

  /** Damages the target; the dagger is released when it has no pierce left or a shield stopped it. */
  resolveHit(
    projectile: Projectile,
    target: Enemy | Boss,
    isBoss: boolean,
    blocked: boolean
  ): boolean {
    if (blocked) return true
    dealProjectileDamage(this.context, projectile.damageMultiplier, target, isBoss)
    if (projectile.piercesRemaining === 0) return true
    // A positive budget pays one pierce; -1 (unlimited) never releases here.
    if (projectile.piercesRemaining > 0) projectile.piercesRemaining -= 1
    return false
  }

  /** The play time gathered toward the next cast (saved by a run save, feature 038). */
  get cooldownProgressMs(): number {
    return this.cooldown.progressMs
  }

  restoreCooldownProgress(progressMs: number): void {
    this.cooldown.restore(progressMs)
  }

  clear(): void {
    this.cooldown.reset()
  }
}
