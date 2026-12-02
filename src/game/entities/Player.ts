import * as Phaser from "phaser"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import type { CharacterStats } from "@/types/character"
import type { WeaponType } from "@/types/item"
import type { Facing, HeroId, HeroRigFile, PartsFile, SkillClip } from "@/types/heroArt"
import { HeroRig, readAtlasScale } from "@/game/entities/player/HeroRig"
import { WeaponSwing } from "@/game/entities/player/WeaponSwing"
import { HeroItemGlow } from "@/game/entities/player/HeroItemGlow"
import { PARTS_JSON_KEY, RUN_ATLAS_KEY, rigJsonKey, weaponTextureKey } from "@/heroArt/assets"
import { EMPTY_LOOKS, heroLooks, lookKey } from "@/heroArt/looks"
import {
  heroItemGlowKey,
  auraKeyFor,
  resolveAppearanceItems,
  type EquippedSnapshot,
} from "@/game/entities/playerAppearance"
import { getAuraStep } from "@/styles/tokens"
import { WEAPON_IMAGE_PX } from "@/data/heroArt.config"
import { THROWN_BOW_HEIGHT_PX } from "@/data/specialSkills.config"
import { heroAuraStepFor } from "@/data/heroAura.rules"
import { resolveMove } from "@/data/obstacleCollision.rules"
import { applyRunPassives } from "@/data/runStats.rules"
import { critRollChance as capCritChance } from "@/data/heroCombat.rules"
import type { RunSkillLevels } from "@/data/skillOffers.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"

const GLOW_TEXTURE_KEY = "glow_mask"
/** Pixel size of the generated `glow_mask` texture (RunScene.buildGlowMaskTexture), used by the aura. */
const GLOW_TEXTURE_SIZE = 64
/** The hero's approximate height in pixels; the aura scale is a multiple of it. */
const HERO_AURA_BASE_SIZE = 44
/** Local-container position of the aura sprite, at the hero's centre. */
const HERO_AURA_Y = -4

// Tight torso-only hitbox — the player should not take damage from enemies
// grazing their visual "edge".  13 px ≈ the warrior's chest/belt region.
/** The hero's body radius in px (the arena keeps the hero's centre this far inside its wall). */
export const PLAYER_BODY_RADIUS = HERO_BODY_RADIUS
const BODY_RADIUS = PLAYER_BODY_RADIUS

/**
 * Sets up the hero's circle body, centred on the container (offset 0: the container is 2 x radius
 * wide). The container never flips (the rig mirrors its own parts, research R19.4), so the offset
 * is set here once and never changes.
 */
export const configureHeroBody = (
  body: Pick<Phaser.Physics.Arcade.Body, "setCircle" | "setAllowGravity" | "setImmovable">
): void => {
  body.setCircle(BODY_RADIUS, 0, 0)
  body.setAllowGravity(false)
  body.setImmovable(true)
}

/** The hero's rig file and the parts file the scene loaded into the JSON cache (RunScene.preload). */
const readHeroFiles = (
  scene: Phaser.Scene,
  heroId: string
): { rigFile: HeroRigFile; parts: PartsFile } => {
  const rigFile = scene.cache.json.get(rigJsonKey(heroId as HeroId)) as HeroRigFile | undefined
  if (!rigFile) throw new Error(`The rig file of "${heroId}" is not loaded`)
  const parts = scene.cache.json.get(PARTS_JSON_KEY) as PartsFile | undefined
  if (!parts) throw new Error("The hero parts file (parts.json) is not loaded")
  return { rigFile, parts }
}

/**
 * The run hero (feature 017). A Phaser Container carries an arcade physics body so RunScene can
 * treat the player as a first-class participant in the enemy-overlap graph. The art is drawn by
 * {@link HeroRig} (rig-animated chibi sprites from the run atlas, one 3/4 view facing right,
 * mirrored inside the rig); the attack swing is {@link WeaponSwing}. The container is never
 * flipped, so the physics body, the aura and the aim stay centred.
 */
export class Player {
  readonly container: Phaser.GameObjects.Container
  /** Hero archetype ("warrior" | "mage" | "archer"). Used by the special skill and the hero rig. */
  readonly heroId: string
  hp: number
  maxHp: number
  def: number
  moveSpeed: number
  atk: number
  attackSpeed: number
  critChance: number
  /**
   * The chance every crit roll uses: crit chance capped at 50% (`heroCombat.rules`, feature 036).
   * `critChance` stays the uncapped stat.
   */
  critRollChance: number
  critDmg: number
  pickupRadius: number

  private readonly rig: HeroRig
  private readonly swing: WeaponSwing
  /** Unit vector of the last non-zero movement; a new run starts facing right. */
  private aimX = 1
  private aimY = 0
  private currentWeaponType: WeaponType | undefined = undefined
  private hurtFlashMs = 0
  private readonly scene: Phaser.Scene
  /** Scratch point `move` writes the obstacle-resolved position into (feature 021, no allocation). */
  private readonly obstacleScratch = { x: 0, y: 0 }

  // ── Hit flash ────────────────────────────────────────────────────────────
  private hitFlashTimer: Phaser.Time.TimerEvent | null = null

  /**
   * The Archer's thrown bow (feature 027): built once, hidden, the last child of the container,
   * outside the mirrored parts, so its x/y are offsets from the hero and it draws above him.
   * `null` for the other heroes.
   */
  readonly thrownWeapon: Phaser.GameObjects.Sprite | null

  /**
   * The offset from `container.y` to the hero's drawn middle (negative: above), computed once
   * from his rig. The Golden Ward orbit is centred on `(container.x, container.y + this)`.
   */
  get visualCentreOffsetY(): number {
    return this.rig.drawnCentreOffsetY
  }

  /** The weapon sprite of the rig; hidden without a weapon look. */
  readonly weaponSprite: Phaser.GameObjects.Sprite
  /** The held weapon type's base scale (heightPx / PNG height); the weapon glow undoes it. */
  get weaponBaseScale(): number {
    return this.rig.weaponBaseScale
  }

  /**
   * The rig's armor glow copy: one Glow filter outlines it as a whole (kept under its old name
   * for the Cypress probe). It is sized before any filter is enabled (see HeroRig).
   */
  readonly armorContainer: Phaser.GameObjects.Container
  /** The weapon and armor outline filters (feature 010, research R12). */
  private readonly itemGlow: HeroItemGlow
  /**
   * Dirty-check key of the weapon and armor outline: the two glow steps (see `heroItemGlowKey`).
   * The filters are rebuilt only when it changes, never by no-op equipment refreshes.
   */
  private lastGlowKey = ""
  /** Dirty key of the hero's looks; the rig starts with no gear, so it starts as that key. */
  private lastLookKey = lookKey(EMPTY_LOOKS)

  /** Dirty key of the hero aura (feature 010): the aura step, empty without one. */
  private lastAuraKey = ""
  /** The single additive hero aura sprite, behind every layer. */
  private auraSprite: Phaser.GameObjects.Sprite | null = null
  private auraTween: Phaser.Tweens.Tween | null = null

  /**
   * The stats without the run's passives (feature 028): the constructor stats, then whatever
   * `applyStats` last received. The live fields are always these plus the passives.
   */
  permanentStats: CharacterStats
  /** The passive levels last handed to `setRunPassives`; empty before any pick. */
  private runPassiveLevels: RunSkillLevels = {}

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    stats: CharacterStats,
    heroId = "warrior"
  ) {
    this.scene = scene
    this.heroId = heroId
    this.permanentStats = stats
    this.maxHp = Math.round(stats.hp)
    this.hp = this.maxHp
    this.def = stats.def
    this.moveSpeed = stats.moveSpeed
    this.atk = stats.atk
    this.attackSpeed = stats.attackSpeed
    this.critChance = stats.critChance
    this.critRollChance = capCritChance(stats.critChance)
    this.critDmg = stats.critDmg
    this.pickupRadius = stats.pickupRadius

    this.swing = new WeaponSwing(scene)
    this.container = scene.add.container(x, y)
    const { rigFile, parts } = readHeroFiles(scene, heroId)
    this.rig = new HeroRig(
      scene,
      this.container,
      heroId,
      rigFile,
      parts,
      readAtlasScale(scene.textures.get(RUN_ATLAS_KEY)),
      this.swing.offset
    )
    this.weaponSprite = this.rig.weaponSprite
    this.armorContainer = this.rig.armorGlowCopy
    this.container.setDepth(10)
    this.container.setSize(BODY_RADIUS * 2, BODY_RADIUS * 2)
    scene.physics.add.existing(this.container)
    configureHeroBody(this.container.body as Phaser.Physics.Arcade.Body)

    const thrownScale = THROWN_BOW_HEIGHT_PX / WEAPON_IMAGE_PX
    if (heroId === "archer") {
      const thrown = scene.add.sprite(0, 0, weaponTextureKey("bow"))
      thrown.setOrigin(0.5, 0.5)
      thrown.setScale(thrownScale)
      thrown.setVisible(false)
      this.container.add(thrown)
      this.thrownWeapon = thrown
    } else {
      this.thrownWeapon = null
    }

    this.itemGlow = new HeroItemGlow(
      scene,
      this.weaponSprite,
      this.armorContainer,
      () => this.rig.weaponBaseScale,
      this.thrownWeapon ? { sprite: this.thrownWeapon, scale: thrownScale } : undefined
    )

    this.rig.update(0)
  }

  /**
   * Position update driven by the input vector. Clamps to world bounds
   * BEFORE writing to the container — the scene never touches x/y
   * directly, so this is the only place we reconcile movement.
   *
   * Feature 021: with an obstacle field the position is then resolved against it, on every call
   * (also standing still), so a blink landing, a resume position or a returning obstacle never
   * leaves the hero inside one. `null` or omitted behaves as before.
   */
  move(
    vector: { x: number; y: number },
    deltaMs: number,
    worldMin: number,
    worldMax: number,
    obstacles: ObstacleField | null = null
  ): void {
    const previousX = this.container.x
    const previousY = this.container.y
    const moving = vector.x !== 0 || vector.y !== 0

    if (moving) {
      const length = Math.hypot(vector.x, vector.y)
      this.aimX = vector.x / length
      this.aimY = vector.y / length
    }

    if (moving) {
      const seconds = deltaMs / 1000
      const candidateX = this.container.x + vector.x * this.moveSpeed * seconds
      const candidateY = this.container.y + vector.y * this.moveSpeed * seconds
      const minBound = worldMin + BODY_RADIUS
      const maxBound = worldMax - BODY_RADIUS
      this.container.x = Phaser.Math.Clamp(candidateX, minBound, maxBound)
      this.container.y = Phaser.Math.Clamp(candidateY, minBound, maxBound)
    }

    if (obstacles) {
      const resolved = this.obstacleScratch
      const moved = resolveMove(
        obstacles,
        previousX,
        previousY,
        this.container.x,
        this.container.y,
        BODY_RADIUS,
        resolved
      )
      if (moved) {
        this.container.x = resolved.x
        this.container.y = resolved.y
      }
    }

    this.rig.setMovement(vector.x, vector.y)
    this.rig.update(deltaMs)

    if (this.hurtFlashMs > 0) {
      this.hurtFlashMs -= deltaMs
      if (this.hurtFlashMs <= 0) {
        this.container.alpha = 1
      }
    }
  }

  /**
   * Writes the world position the staff's beam starts at (the weapon art's beam start, as drawn
   * now) into `out`. Returns false, leaving `out` alone, when the held weapon has none (feature
   * 018). Allocates nothing.
   */
  writeBeamStart(out: { x: number; y: number }): boolean {
    if (!this.rig.writeBeamStart(out)) return false
    out.x += this.container.x
    out.y += this.container.y
    return true
  }

  /**
   * Writes the world position the bow's arrows start at (the weapon art's arrow start, as drawn
   * now) into `out`. Returns false, leaving `out` alone, when the held weapon has none (feature
   * 019). Allocates nothing.
   */
  writeArrowStart(out: { x: number; y: number }): boolean {
    if (!this.rig.writeArrowStart(out)) return false
    out.x += this.container.x
    out.y += this.container.y
    return true
  }

  /**
   * Writes the held weapon's image point (u, v) (0-1, y from the top) into `out`, relative to the
   * Player container (feature 027: the Arrow Storm's release point). "Local" because its siblings
   * `writeBeamStart` and `writeArrowStart` return world positions. Returns false, leaving `out`
   * alone, when no weapon is shown. Allocates nothing.
   */
  writeWeaponLocalPoint(u: number, v: number, out: { x: number; y: number }): boolean {
    return this.rig.writeWeaponPoint(u, v, out)
  }

  /** Plays a skill clip over the locomotion clip (feature 027); see HeroRig.playSkillClip. */
  playSkillClip(first: SkillClip, then: SkillClip | null): void {
    this.rig.playSkillClip(first, then)
  }

  /** Ends the running skill clip; back to the locomotion clip. */
  endSkillClip(): void {
    this.rig.endSkillClip()
  }

  /** Hides or shows the held weapon (the Arrow Storm throws the bow). */
  setWeaponHidden(hidden: boolean): void {
    this.rig.setWeaponHidden(hidden)
  }

  /** Lifts the drawn hero by `px` game px; the container and its physics body stay (Cleave jump). */
  setLift(px: number): void {
    this.rig.setLift(px)
  }

  /** The hero's facing: 1 = facing right as drawn, -1 = mirrored (the rig's). Feature 023. */
  getFacing(): Facing {
    return this.rig.getFacing()
  }

  /** Trigger the one-shot attack clip with weapon-type-specific animation. */
  playAttack(aimY = this.aimY): void {
    this.swing.trigger(this.currentWeaponType, aimY)
  }

  /**
   * Writes the exact (unsnapped) unit vector of the last movement into `out`; standing still keeps
   * it. Allocates nothing (feature 040: the sword reads it on every swing).
   */
  writeAimDirection(out: { x: number; y: number }): void {
    out.x = this.aimX
    out.y = this.aimY
  }

  takeDamage(amount: number): void {
    this.hp = Math.max(0, this.hp - amount)
    this.hurtFlashMs = 90
    this.container.alpha = 0.55
    this.scene.cameras.main.shake(60, 0.002)
    this.triggerHitFlash()
  }

  /**
   * Heals by `amount`, never above `maxHp`. Returns whether the integer HP changed, so the caller
   * knows when to tell the HUD.
   */
  heal(amount: number): boolean {
    const before = Math.round(this.hp)
    this.hp = Math.min(this.maxHp, this.hp + amount)
    return Math.round(this.hp) !== before
  }

  /**
   * Re-apply stats from the composable. Preserves current HP ratio when
   * max HP shifts so gear upgrades mid-run feel natural.
   */
  applyStats(permanent: CharacterStats): void {
    this.permanentStats = permanent
    this.applyLiveStats(applyRunPassives(permanent, this.runPassiveLevels), false)
  }

  /**
   * Recomputes every stat from the permanent stats and the run's passive levels (feature 028,
   * data-model §3). Idempotent: the same levels give the same stats. A `maxHp` rise adds the same
   * amount to `hp`; a fall never heals.
   */
  setRunPassives(levels: RunSkillLevels): void {
    this.runPassiveLevels = levels
    this.applyLiveStats(applyRunPassives(this.permanentStats, levels), true)
  }

  private applyLiveStats(stats: CharacterStats, addGainedHp: boolean): void {
    this.def = stats.def
    this.moveSpeed = stats.moveSpeed
    this.atk = stats.atk
    this.attackSpeed = stats.attackSpeed
    this.critChance = stats.critChance
    this.critRollChance = capCritChance(stats.critChance)
    this.critDmg = stats.critDmg
    this.pickupRadius = stats.pickupRadius
    const nextMax = Math.round(stats.hp)
    if (nextMax !== this.maxHp) {
      if (addGainedHp) {
        const gained = nextMax - this.maxHp
        this.maxHp = nextMax
        this.hp = Math.min(this.maxHp, this.hp + Math.max(0, gained))
      } else {
        const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1
        this.maxHp = nextMax
        this.hp = Math.min(this.maxHp, Math.round(nextMax * ratio))
      }
    }
  }

  /**
   * Reads equipped gear from the game state snapshot: the hero's looks (the gear shown on the rig,
   * set only when the look key changes), the weapon type for the swing, the aura and the item
   * outlines.
   *
   * Glow rules (feature 010, research R12):
   *   - Only the `weapon` and `armor` get an outline, each in its own level's step from +6.
   *   - Ring, amulet, helmet, gloves and boots never glow on the hero.
   *   - Dirty-check via `lastGlowKey` prevents redundant filter/tween churn.
   *
   * This runs ONLY on state changes (via the subscribe() firehose),
   * never per-frame.
   */
  updateAppearance(snapshot: EquippedSnapshot): void {
    const { weapon: weaponItem, armor: armorItem } = resolveAppearanceItems(snapshot)
    this.currentWeaponType = weaponItem?.weaponType

    // ── Gear looks — the rig rebuilds its frame tables only when the looks change ──
    const looks = heroLooks(snapshot.inventory, snapshot.equipped)
    const nextLookKey = lookKey(looks)
    if (nextLookKey !== this.lastLookKey) {
      this.lastLookKey = nextLookKey
      this.rig.setLooks(looks)
    }

    // ── Hero aura — its own dirty key, checked before the outline's early return ──
    const auraKey = auraKeyFor(snapshot)
    if (auraKey !== this.lastAuraKey) {
      this.lastAuraKey = auraKey
      this.applyHeroAura(heroAuraStepFor(snapshot.inventory, snapshot.equipped))
    }

    // ── Weapon and armor outline — rebuilt only when a glow step changes ──
    const glowKey = heroItemGlowKey(weaponItem, armorItem)
    if (glowKey === this.lastGlowKey) return
    this.lastGlowKey = glowKey

    this.itemGlow.apply(weaponItem?.level ?? 0, armorItem?.level ?? 0)
  }

  /**
   * Rebuilds the hero-wide aura (feature 010 FR-015): one additive `glow_mask` sprite behind every
   * layer with one yoyo tween of scale and alpha. Runs only when the aura step changes, never per
   * frame; the previous sprite and tween are destroyed first.
   */
  private applyHeroAura(step: number | null): void {
    this.tearDownHeroAura()

    const aura = getAuraStep(step)
    if (!aura) return

    const baseScale = (HERO_AURA_BASE_SIZE / GLOW_TEXTURE_SIZE) * aura.runScale
    const sprite = this.scene.add.sprite(0, HERO_AURA_Y, GLOW_TEXTURE_KEY)
    sprite.setBlendMode(Phaser.BlendModes.ADD)
    sprite.setTint(aura.phaserColor)
    sprite.setScale(baseScale * 0.9)
    sprite.setAlpha(aura.runAlphaMin)
    this.container.addAt(sprite, 0)
    this.auraSprite = sprite

    this.auraTween = this.scene.tweens.add({
      targets: sprite,
      scale: baseScale,
      alpha: aura.runAlphaMax,
      duration: aura.runPulseMs,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })
  }

  /** Stops the aura tween and destroys the aura sprite. Safe when none is active. */
  private tearDownHeroAura(): void {
    if (this.auraTween) {
      this.auraTween.stop()
      this.auraTween.remove()
      this.auraTween = null
    }
    if (this.auraSprite) {
      this.auraSprite.destroy()
      this.auraSprite = null
    }
  }

  getWorldPosition(): { x: number; y: number } {
    return { x: this.container.x, y: this.container.y }
  }

  // ── Hit flash ──────────────────────────────────────────────────────────────

  /**
   * Flashes the hero solid white for `duration` ms to signal incoming damage. Overlapping hits
   * reset the timer so the flash always stays up for the full duration of the most recent hit.
   */
  private triggerHitFlash(duration = 100): void {
    if (this.hitFlashTimer === null) this.rig.setFlash(true)
    // Already white: just extend the timer below.

    this.hitFlashTimer?.remove()
    this.hitFlashTimer = this.scene.time.delayedCall(duration, () => {
      this.clearHitFlash()
    })
  }

  /** Puts the hero's sprites back to their normal colours. */
  private clearHitFlash(): void {
    this.rig.setFlash(false)
    this.hitFlashTimer = null
  }

  /**
   * Starts the Died animation and returns its length in ms (the run scene waits that long before
   * the result modal). The rig ignores movement from then on.
   */
  playDied(): number {
    return this.rig.playDied()
  }

  destroy(): void {
    // Cancel any pending flash timer and restore colours before teardown so
    // pooled/restarted scenes never inherit a white-tinted player.
    if (this.hitFlashTimer) {
      this.hitFlashTimer.remove()
      this.clearHitFlash()
    }
    this.swing.destroy()

    // Remove the outline filters and stop their tweens, and destroy the aura sprite, before
    // container teardown to prevent dangling tween updates against released GameObjects.
    this.itemGlow.destroy()
    this.tearDownHeroAura()
    this.thrownWeapon?.destroy()

    // The rig destroys its own glow copy and parts; the container then holds only what is left
    // (the aura is already gone), so nothing is destroyed twice.
    this.rig.destroy()
    this.container.destroy()
  }
}
