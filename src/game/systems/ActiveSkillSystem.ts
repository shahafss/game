import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { Projectile } from "@/game/entities/Projectile"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { SkillBosses, SkillCallbacks } from "@/game/systems/skills/skillHits"
import type { Rng } from "@/data/rng"
import { MAX_SKILL_LEVEL } from "@/data/skills.catalog"
import type { ActiveSkillId } from "@/types/skills"
import { TwinFang } from "@/game/systems/actives/TwinFang"
import { Fireball } from "@/game/systems/actives/Fireball"
import { Shuriken } from "@/game/systems/actives/Shuriken"
import { ToxicPool } from "@/game/systems/actives/ToxicPool"
import { WindBoomerang } from "@/game/systems/actives/WindBoomerang"
import { GoldenWard } from "@/game/systems/actives/GoldenWard"

// Feature 028 (FR-009, FR-010, FR-012; research R4; contracts/active-skills.md): the system that
// replaces CombatSystem. It owns one small class per active skill; the classes come in later tasks.

/** What the LevelUpDirector sees of the system. */
export interface ActiveSkillRegistry {
  /** Registers the skill at level 1 and builds its class (and pools) once. */
  addSkill(skillId: ActiveSkillId): void
  setSkillLevel(skillId: ActiveSkillId, level: number): void
  getActiveSkills(): ReadonlyMap<ActiveSkillId, number>
}

/** One active skill: its own cooldown, aim and hits. */
export interface ActiveSkill {
  readonly id: ActiveSkillId
  setLevel(level: number): void
  update(deltaMs: number, cooldownFactor: number, elapsedMs: number): void
  resolveHit?(
    projectile: Projectile,
    target: Enemy | Boss,
    isBoss: boolean,
    blocked: boolean
  ): boolean
  onExpired?(projectile: Projectile): void
  onEnemyKilled?(enemy: Enemy): void
  clear(): void
}

export interface ActiveSkillContext {
  scene: Phaser.Scene
  player: Player
  enemies: EnemyPool
  /** The scene's BossDirector. */
  bosses: SkillBosses
  projectiles: ProjectilePool
  /** The run's `combat` stream (crit rolls, pool fallback points). */
  random: Rng
  callbacks: SkillCallbacks
  /** The director's cached activeCooldownFactor (Focus); no allocation. */
  getCooldownFactor: () => number
}

/** Builds the class of a skill, or null while the id has none yet. */
export type ActiveSkillFactory = (
  skillId: ActiveSkillId,
  context: ActiveSkillContext
) => ActiveSkill | null

type ActiveSkillClass = new (context: ActiveSkillContext) => ActiveSkill

/** The skill classes by id; each one is added by its own task. An id without a class does nothing. */
const SKILL_CLASSES: Readonly<Partial<Record<ActiveSkillId, ActiveSkillClass>>> = {
  twin_fang: TwinFang,
  fireball: Fireball,
  shuriken: Shuriken,
  toxic_pool: ToxicPool,
  wind_boomerang: WindBoomerang,
  golden_ward: GoldenWard,
}

export const createActiveSkill: ActiveSkillFactory = (skillId, context) => {
  const SkillClass = SKILL_CLASSES[skillId]
  return SkillClass ? new SkillClass(context) : null
}

interface SkillEntry {
  readonly id: ActiveSkillId
  readonly skill: ActiveSkill | null
}

export class ActiveSkillSystem implements ActiveSkillRegistry {
  private readonly context: ActiveSkillContext
  private readonly factory: ActiveSkillFactory
  /** Registration order; the per-frame loop walks this array (no iterator allocation). */
  private readonly entries: SkillEntry[] = []
  private readonly levels = new Map<ActiveSkillId, number>()
  private readonly skillsById = new Map<ActiveSkillId, ActiveSkill | null>()
  private elapsedMs = 0

  constructor(context: ActiveSkillContext, factory: ActiveSkillFactory = createActiveSkill) {
    this.context = context
    this.factory = factory
  }

  addSkill(skillId: ActiveSkillId): void {
    if (this.levels.has(skillId)) return
    const skill = this.factory(skillId, this.context)
    this.entries.push({ id: skillId, skill })
    this.skillsById.set(skillId, skill)
    this.levels.set(skillId, 1)
    skill?.setLevel(1)
  }

  setSkillLevel(skillId: ActiveSkillId, level: number): void {
    if (!this.levels.has(skillId)) return
    const clamped = Math.min(MAX_SKILL_LEVEL, Math.max(1, Math.round(level)))
    this.levels.set(skillId, clamped)
    this.skillsById.get(skillId)?.setLevel(clamped)
  }

  getActiveSkills(): ReadonlyMap<ActiveSkillId, number> {
    return this.levels
  }

  /** Never reads `player.attackSpeed` (FR-010): the cooldown factor is the only speed-up. */
  update(deltaMs: number): void {
    this.elapsedMs += deltaMs
    const cooldownFactor = this.context.getCooldownFactor()
    for (let i = 0; i < this.entries.length; i++) {
      this.entries[i].skill?.update(deltaMs, cooldownFactor, this.elapsedMs)
    }
  }

  /**
   * Hands a projectile hit to the skill that fired it. Returns true when the projectile should be
   * released; a skill without a `resolveHit` releases it on every hit. `blocked` is true when a
   * shieldbearer's front arc stopped it (no damage then; a fireball still explodes).
   */
  resolveProjectileHit(
    projectile: Projectile,
    target: Enemy | Boss,
    isBoss: boolean,
    blocked: boolean
  ): boolean {
    const skill = projectile.activeSkill
    if (skill === null || !skill.resolveHit) return true
    return skill.resolveHit(projectile, target, isBoss, blocked)
  }

  /** An active projectile ran out (range end, boomerang caught); called before its release. */
  onProjectileExpired(projectile: Projectile): void {
    projectile.activeSkill?.onExpired?.(projectile)
  }

  /** A regular enemy died (Venom Bloom queues a pool at the death point). */
  onEnemyKilled(enemy: Enemy): void {
    for (let i = 0; i < this.entries.length; i++) {
      this.entries[i].skill?.onEnemyKilled?.(enemy)
    }
  }

  /** Releases every pooled sprite; run end and teardown. */
  clear(): void {
    for (let i = 0; i < this.entries.length; i++) {
      this.entries[i].skill?.clear()
    }
  }
}
