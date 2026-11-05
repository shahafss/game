import type { Player } from "@/game/entities/Player"
import type { ProjectileFireOptions } from "@/game/entities/Projectile"
import type { ProjectilePool } from "@/game/pools/ProjectilePool"
import type { SkillRunner } from "@/game/systems/skills/SkillRunner"
import type { Rng } from "@/data/rng"
import type { Enemy } from "@/game/entities/Enemy"
import type { Boss } from "@/game/entities/Boss"
import type { AreaHit, SkillHits } from "@/game/systems/skills/skillHits"
import {
  skillHitDamage,
  stormArrowsDue,
  stormArrowTimeMs,
  stormOrbitOffset,
} from "@/data/specialSkills.rules"
import {
  STORM_ARROW_SPEED,
  STORM_BOW_DAMAGE_MULT,
  STORM_BOW_HIT_RADIUS_PX,
  STORM_DAMAGE_MULT,
  STORM_FLY_OUT_MS,
  STORM_ORBIT_MS,
  STORM_ORBITS,
  STORM_PIERCE,
  STORM_RANGE_MS,
  STORM_RELEASE_MS,
  STORM_RETURN_MS,
  STORM_SPIN_RAD_PER_S,
} from "@/data/specialSkills.config"

type StormPhase = "idle" | "throwing" | "flyOut" | "orbit" | "return"

/**
 * Archer: Arrow Storm (feature 027, research R9).
 *
 * The Throwing clip plays, the bow leaves the hand at STORM_RELEASE_MS, flies out to the orbit
 * start, orbits the hero STORM_ORBITS times while firing 48 arrows straight outward, then returns
 * to the hand. The arrows are standard pooled projectiles (RunScene's overlap system handles the
 * hits). The spinning bow also hits every enemy and boss within STORM_BOW_HIT_RADIUS_PX of it for
 * STORM_BOW_DAMAGE_MULT x atk during the orbit, each target at most once per turn (FR-021a). The
 * whole timeline runs in `update` on the game clock: no timer, tween or game object is made per
 * cast, and a pause or a clear() leaves nothing pending.
 */
export class ArrowStorm implements SkillRunner {
  private readonly player: Player
  private readonly projectiles: ProjectilePool
  private readonly hits: SkillHits
  private readonly random: Rng

  private phase: StormPhase = "idle"
  /** Time spent in the current phase, ms. */
  private phaseMs = 0
  /** True from the release until the bow is back in the hand (basic attacks are suppressed). */
  private weaponOut = false
  /** The bow's accumulated spin, radians. */
  private spin = 0
  /** Arrows fired in this cast, skipped ones included. */
  private arrowsFired = 0
  /** Orbit time of the last update, for `stormArrowsDue`. */
  private lastOrbitMs = 0
  /** Where the orbit starts (0 = to the right, PI = to the left), set at the release. */
  private startAngle = 0

  /** The bow's contact hit: refilled with the bow's position per orbit update (no allocation). */
  private readonly bowHit: AreaHit = {
    centreX: 0,
    centreY: 0,
    radius: STORM_BOW_HIT_RADIUS_PX,
    multiplier: STORM_BOW_DAMAGE_MULT,
    knockback: 0,
    hitEnemies: new Set<Enemy>(),
    hitBosses: new Set<Boss>(),
  }
  /** The orbit turn the bow hit sets belong to (0 to STORM_ORBITS - 1). */
  private bowHitTurn = 0

  /** The hand point (relative to the hero) the bow leaves from and returns to. */
  private readonly hand = { x: 0, y: 0 }
  /** The orbit's first offset, where the fly-out ends. */
  private readonly orbitStart = { x: 0, y: 0 }
  /** The orbit's last offset, where the return starts. */
  private readonly orbitEnd = { x: 0, y: 0 }
  /** Scratch offset for the bow and the arrows. */
  private readonly offset = { x: 0, y: 0 }
  /** One options object, refilled for every arrow (no literal per arrow). */
  private readonly fireOptions: ProjectileFireOptions = {
    x: 0,
    y: 0,
    dirX: 0,
    dirY: 0,
    speed: STORM_ARROW_SPEED,
    damage: 0,
    crit: false,
    rangeMs: STORM_RANGE_MS,
    look: "arrow",
    piercesRemaining: STORM_PIERCE,
  }

  constructor(player: Player, projectiles: ProjectilePool, hits: SkillHits, random: Rng) {
    this.player = player
    this.projectiles = projectiles
    this.hits = hits
    this.random = random
  }

  /** True while the bow is out of the Archer's hands (release to return). */
  get isWeaponOut(): boolean {
    return this.weaponOut
  }

  start(): void {
    // A cast while one runs cannot happen (the cooldown), but a restart must not leave the bow out.
    if (this.phase !== "idle") this.clear()
    this.phase = "throwing"
    this.phaseMs = 0
    this.arrowsFired = 0
    this.lastOrbitMs = 0
    this.spin = 0
    this.resetBowHits()
    this.player.playSkillClip("Throwing", null)
  }

  update(deltaMs: number): void {
    let remainingMs = deltaMs
    // A long frame carries into the next phase: each pass spends time in one phase.
    while (this.isRunning) {
      remainingMs -= this.stepPhase(remainingMs)
      if (remainingMs <= 0) break
    }
  }

  private get isRunning(): boolean {
    return this.phase !== "idle"
  }

  clear(): void {
    if (this.phase === "idle") return
    this.phase = "idle"
    this.weaponOut = false
    this.hideThrownBow()
    this.resetBowHits()
    this.player.setWeaponHidden(false)
    this.player.endSkillClip()
  }

  destroy(): void {
    this.clear()
  }

  /**
   * Advances the current phase by up to `availableMs` and returns the time it used (all of it,
   * unless the phase ended first). A phase that ends enters the next one.
   */
  private stepPhase(availableMs: number): number {
    switch (this.phase) {
      case "throwing":
        return this.stepThrowing(availableMs)
      case "flyOut":
        return this.stepFlyOut(availableMs)
      case "orbit":
        return this.stepOrbit(availableMs)
      case "return":
        return this.stepReturn(availableMs)
      case "idle":
        return availableMs
    }
  }

  private stepThrowing(availableMs: number): number {
    const usedMs = Math.min(availableMs, STORM_RELEASE_MS - this.phaseMs)
    this.phaseMs += usedMs
    if (this.phaseMs >= STORM_RELEASE_MS) this.release()
    return usedMs
  }

  /** The bow leaves the hand: read the hand point first (a hidden weapon has none). */
  private release(): void {
    if (!this.player.writeWeaponLocalPoint(0.5, 0.5, this.hand)) {
      this.hand.x = 0
      this.hand.y = 0
    }
    this.player.setWeaponHidden(true)
    this.weaponOut = true
    this.startAngle = this.player.getFacing() < 0 ? Math.PI : 0
    stormOrbitOffset(0, this.startAngle, this.orbitStart)
    stormOrbitOffset(STORM_ORBIT_MS, this.startAngle, this.orbitEnd)
    this.placeThrownBow(this.hand.x, this.hand.y)
    this.showThrownBow()
    this.enterPhase("flyOut")
  }

  private stepFlyOut(availableMs: number): number {
    const usedMs = Math.min(availableMs, STORM_FLY_OUT_MS - this.phaseMs)
    this.phaseMs += usedMs
    this.spinBow(usedMs)
    const share = this.phaseMs / STORM_FLY_OUT_MS
    this.placeThrownBow(
      this.hand.x + (this.orbitStart.x - this.hand.x) * share,
      this.hand.y + (this.orbitStart.y - this.hand.y) * share
    )
    if (this.phaseMs >= STORM_FLY_OUT_MS) this.enterPhase("orbit")
    return usedMs
  }

  private stepOrbit(availableMs: number): number {
    const usedMs = Math.min(availableMs, STORM_ORBIT_MS - this.phaseMs)
    const previousMs = this.lastOrbitMs
    this.phaseMs += usedMs
    this.spinBow(usedMs)
    stormOrbitOffset(this.phaseMs, this.startAngle, this.offset)
    this.placeThrownBow(this.offset.x, this.offset.y)

    const due = stormArrowsDue(previousMs, this.phaseMs, this.arrowsFired)
    // Arrow 0 is due on the first orbit update; a long frame fires several.
    for (let step = 0; step < due; step++) this.fireArrow(this.arrowsFired + step)
    this.arrowsFired += due
    this.lastOrbitMs = this.phaseMs

    this.hitWithBow()
    // A final-boss kill in the bow hit may have cleared the skill: the phase is idle then.
    if (this.phase === "orbit" && this.phaseMs >= STORM_ORBIT_MS) this.enterPhase("return")
    return usedMs
  }

  /**
   * The bow hits what is within its radius at its position at the end of this step. A new orbit
   * turn empties the hit sets, so a target is hit at most once per turn (3 times per cast).
   */
  private hitWithBow(): void {
    const turn = Math.min(
      STORM_ORBITS - 1,
      Math.floor((this.phaseMs * STORM_ORBITS) / STORM_ORBIT_MS)
    )
    if (turn !== this.bowHitTurn) {
      this.resetBowHits()
      this.bowHitTurn = turn
    }
    // fireArrow reuses the scratch offset, so read the bow's own offset again.
    stormOrbitOffset(this.phaseMs, this.startAngle, this.offset)
    this.bowHit.centreX = this.player.container.x + this.offset.x
    this.bowHit.centreY = this.player.container.y + this.offset.y
    this.hits.hitArea(this.bowHit)
  }

  private resetBowHits(): void {
    this.bowHitTurn = 0
    this.bowHit.hitEnemies?.clear()
    this.bowHit.hitBosses?.clear()
  }

  /** Fires arrow `index` from the hero + the orbit offset at its time, straight outward. */
  private fireArrow(index: number): void {
    const arrow = this.projectiles.acquire()
    if (!arrow) return
    stormOrbitOffset(stormArrowTimeMs(index), this.startAngle, this.offset)
    const length = Math.hypot(this.offset.x, this.offset.y)
    const crit = this.random() < this.player.critChance
    const options = this.fireOptions
    options.x = this.player.container.x + this.offset.x
    options.y = this.player.container.y + this.offset.y
    options.dirX = this.offset.x / length
    options.dirY = this.offset.y / length
    options.damage = skillHitDamage(this.player.atk, STORM_DAMAGE_MULT, crit, this.player.critDmg)
    options.crit = crit
    arrow.fire(options)
  }

  private stepReturn(availableMs: number): number {
    const usedMs = Math.min(availableMs, STORM_RETURN_MS - this.phaseMs)
    this.phaseMs += usedMs
    this.spinBow(usedMs)
    const share = this.phaseMs / STORM_RETURN_MS
    this.placeThrownBow(
      this.orbitEnd.x + (this.hand.x - this.orbitEnd.x) * share,
      this.orbitEnd.y + (this.hand.y - this.orbitEnd.y) * share
    )
    if (this.phaseMs >= STORM_RETURN_MS) {
      this.phase = "idle"
      this.weaponOut = false
      this.hideThrownBow()
      this.player.setWeaponHidden(false)
    }
    return usedMs
  }

  private enterPhase(phase: StormPhase): void {
    this.phase = phase
    this.phaseMs = 0
  }

  private spinBow(deltaMs: number): void {
    this.spin += (STORM_SPIN_RAD_PER_S * deltaMs) / 1000
    const thrown = this.player.thrownWeapon
    if (thrown) thrown.rotation = this.spin
  }

  private placeThrownBow(x: number, y: number): void {
    const thrown = this.player.thrownWeapon
    if (!thrown) return
    thrown.x = x
    thrown.y = y
  }

  private showThrownBow(): void {
    this.spin = 0
    const thrown = this.player.thrownWeapon
    if (!thrown) return
    thrown.rotation = 0
    thrown.setVisible(true)
  }

  private hideThrownBow(): void {
    this.player.thrownWeapon?.setVisible(false)
  }
}
