import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import type { EnemyPool } from "@/game/pools/EnemyPool"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { Projectile } from "@/game/entities/Projectile"
import type { LockableTarget } from "@/game/util/math"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { WeaponType } from "@/types/item"
import type { Rng } from "@/data/rng"
import type { BasicAttackStats } from "@/data/basicAttack.config"
import type { Facing } from "@/types/heroArt"
import type { LightningLook, SlashLook } from "@/data/basicAttackCards.config"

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
 * that, because damage is already applied. Feature 040 Revision 1 (research R16): an optional look
 * picks the art of one play, `"void"` for Void Storm's "Dark void"; without it (or with `"plain"`)
 * the play shows today's cyan look.
 */
export interface LightningEffects {
  /**
   * Shows one beam from (x1, y1) to (x2, y2). With an anchor, the start follows it on every update
   * while the beam plays; the end stays fixed.
   */
  playBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    anchor?: BeamAnchor,
    look?: LightningLook
  ): boolean
  /** Shows one impact halo at (x, y). */
  playHalo(x: number, y: number, look?: LightningLook): boolean
}

/**
 * The visual of the sword's attack (feature 023, contracts/sword-slash.md): one fire slash, turned
 * to the aim, mirrored with the hero's facing and fitted to the attack's reach and arc. A narrow
 * seam so the attack can be tested with a stub; the scene passes its SwordSlashSystem. Returns
 * false when the slash was skipped (pool full); the caller ignores that, because damage is already
 * applied. Feature 040 Revision 2 (research R20): an optional look picks the art of one play,
 * `"inferno"` for Trinity Slash's "Inferno + ember sparks"; without it (or with `"plain"`) the play
 * shows today's fire slash.
 */
export interface SwordSlashEffects {
  /** Shows one slash that follows `anchor` (the hero) while it plays. */
  play(
    anchor: { readonly x: number; readonly y: number },
    aimX: number,
    aimY: number,
    facing: Facing,
    range: number,
    arcDeg: number,
    look?: SlashLook
  ): boolean
}

/**
 * The blood splash on a melee hit (feature 023, reusing feature 019's HitSparkSystem). Same
 * contract as {@link SwordSlashEffects}: false when skipped, ignored by the caller.
 */
export interface HitSplashEffects {
  /** Shows one splash at (x, y), spraying along the unit vector (dirX, dirY). */
  play(x: number, y: number, dirX: number, dirY: number): boolean
}

/**
 * The Hunter's Volley glow, light trail and sparkles (feature 040 Revision 1, research R17). A narrow
 * seam so the bow can be tested with a stub; the scene passes its VolleyTrailSystem on a Multishot
 * run. Same contract as {@link HitSplashEffects}: false when skipped (pools full), ignored by the
 * caller, because the arrow flies and hits the same either way.
 */
export interface VolleyTrailEffects {
  /** Follows `projectile`, just fired as a volley arrow, until it is released or fired again. */
  attach(projectile: Projectile): boolean
}

/**
 * Per-frame execution context handed to every {@link AttackStrategy}.
 *
 * The context is owned by {@link BasicAttackSystem}. Strategies must not retain references to it
 * between calls, with one exception: a deferred release (the bow's arrows leave after the kick's
 * delay) may keep the context in its timer callback, provided the strategy implements
 * {@link AttackStrategy.cancelPending} so the owner can remove the timer when combat ends, and the
 * callback checks {@link AttackContext.isDisabled} before it acts. The `stats` block is
 * read-only after construction; per-frame logic must not change it.
 */
export interface AttackContext {
  readonly scene: Phaser.Scene
  readonly player: Player
  readonly enemies: EnemyPool
  readonly projectiles: ProjectilePool
  /**
   * The run's bosses. LockableTarget (feature 040 Revision 3, research R23): a volley arrow may be
   * locked on a boss, so the list carries their spawn counts.
   */
  readonly bosses?: { allBosses: readonly LockableTarget[] }
  readonly stats: BasicAttackStats
  /**
   * The level of the run's basic-attack card (feature 040, research R7): 1..5, already clamped;
   * always 1 for the fists. Read per attack (the card rises during the run); each strategy indexes
   * its shape table with it. Allocates nothing.
   */
  readonly cardLevel: () => number
  /** The run's combat stream (crit rolls; the sword's push rolls, feature 040 Revision 1). */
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
  /** The sword's fire slash (feature 023). Absent: no slash, damage unaffected. */
  readonly slashes?: SwordSlashEffects
  /** The blood splash on a sword hit (feature 023). Absent: no splash, damage unaffected. */
  readonly hitSparks?: HitSplashEffects
  /**
   * The Hunter's Volley trails (feature 040 Revision 1); present only on a Multishot run. Absent:
   * the volley arrows fly without them, damage unaffected.
   */
  readonly volleyTrails?: VolleyTrailEffects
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
  /**
   * Fired by BasicAttackSystem when the cooldown timer expires. True when the attack was made;
   * false when the bow or staff found no target, so the attack stays ready (feature 036).
   */
  execute(ctx: AttackContext): boolean
  /**
   * Removes any deferred release this strategy queued (a timer on the scene clock). Called when
   * combat ends: victory, or the hero's death.
   */
  cancelPending?(): void
}
