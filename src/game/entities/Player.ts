import * as Phaser from "phaser"
import { HERO_BODY_RADIUS } from "@/data/crowd.config"
import { heroBodyOffsetX } from "@/data/crowdSeparation.rules"
import type { CharacterStats, StatBlock } from "@/types/character"
import type { Item, WeaponType } from "@/types/item"
import {
  buildPlayerLayers,
  tintForRarity,
  type BuiltLayers,
} from "@/game/entities/player/PlayerLayers"
import { PlayerAnimator } from "@/game/entities/player/PlayerAnimator"
import {
  HeroItemGlow,
  WEAPON_SPRITE_SCALE,
  buildArmorGlowContainer,
} from "@/game/entities/player/HeroItemGlow"
import {
  heroItemGlowKey,
  auraKeyFor,
  resolveAppearanceItems,
  type EquippedSnapshot,
} from "@/game/entities/playerAppearance"
import { getAuraStep } from "@/styles/tokens"
import { heroAuraStepFor } from "@/data/heroAura.rules"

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
 * Sets up the hero's circle body. The offset follows the facing (see heroBodyOffsetX); it starts
 * facing right and `Player.move` updates it where the container flips.
 */
export const configureHeroBody = (
  body: Pick<Phaser.Physics.Arcade.Body, "setCircle" | "setAllowGravity" | "setImmovable">
): void => {
  body.setCircle(BODY_RADIUS, heroBodyOffsetX(BODY_RADIUS, 1), 0)
  body.setAllowGravity(false)
  body.setImmovable(true)
}

/**
 * Maps the WeaponType discriminator to the Phaser texture key loaded in
 * RunScene.preload. Unmapped types ("none") render no sprite — the slot is
 * either empty or a fallback fist attack.
 */
const WEAPON_TYPE_TEXTURE: Partial<Record<WeaponType, string>> = {
  sword: "wpn_sword",
  bow: "wpn_bow",
  staff: "wpn_staff",
}

/** Local-container offset placing the weapon at the warrior's right-hand grip. */
const WEAPON_HAND_X = 16
const WEAPON_HAND_Y = -6
/** Subtle breathing range — keeps the weapon "alive" without distracting from combat. */
const WEAPON_SWAY_Y_DELTA = 1.6
const WEAPON_SWAY_ROT = 0.07
const WEAPON_SWAY_DURATION_MS = 1400

/**
 * Modular warrior (M5 Phase 1 — Paper Doll).
 *
 * Composition: a Phaser Container holds five layers (boots, armor,
 * body, head, weapon). Each layer is a rarity-tintable primitive group
 * so we avoid asset deps until atlases are ready. The Container also
 * carries an arcade physics body so RunScene can treat the player as a
 * first-class participant in the enemy-overlap graph.
 *
 * Animation is driven by {@link PlayerAnimator} which hands every layer
 * the same frame-perfect local transform — no per-layer Tweens.
 */
export class Player {
  readonly container: Phaser.GameObjects.Container
  /** Hero archetype ("warrior" | "mage" | "archer"). Used for synergy lookups. */
  readonly heroId: string
  hp: number
  maxHp: number
  def: number
  moveSpeed: number
  atk: number
  attackSpeed: number
  critChance: number
  critDmg: number
  pickupRadius: number

  private readonly layers: BuiltLayers
  private readonly animator: PlayerAnimator
  private facingX = 1
  /** Unit vector of the last non-zero movement; a new run starts facing right. */
  private aimX = 1
  private aimY = 0
  private currentWeaponType: WeaponType | undefined = undefined
  private hurtFlashMs = 0
  private readonly scene: Phaser.Scene

  // ── Hit flash ────────────────────────────────────────────────────────────
  // Snapshot of each shape's fillColor taken at flash-start so we can
  // restore it precisely.  Only populated while a flash is in progress.
  private readonly hitFlashSnapshot = new Map<Phaser.GameObjects.GameObject, number>()
  private hitFlashTimer: Phaser.Time.TimerEvent | null = null

  /**
   * The actual paper-doll weapon visual (sword/bow/staff PNG). Sits on top of
   * the rarity-tinted weapon primitives so the player can immediately read
   * which weapon archetype they're holding. Hidden when no weapon is equipped.
   */
  readonly weaponSprite: Phaser.GameObjects.Sprite
  private weaponSwayTween: Phaser.Tweens.Tween | null = null
  /** Cached to avoid redundant setTexture calls when state pings without a real change. */
  private currentWeaponTextureKey: string | null = null

  /**
   * Holds the armor layer's primitives so one Glow filter can outline them as a whole. Sized
   * before any filter is enabled (see {@link buildArmorGlowContainer}).
   */
  private readonly armorContainer: Phaser.GameObjects.Container
  /** The weapon and armor outline filters (feature 010, research R12). */
  private readonly itemGlow: HeroItemGlow
  /**
   * Dirty-check key of the weapon and armor outline: the two glow steps (see `heroItemGlowKey`).
   * The filters are rebuilt only when it changes, never by no-op equipment refreshes.
   */
  private lastGlowKey = ""

  /** Dirty key of the hero aura (feature 010): the aura step, empty without one. */
  private lastAuraKey = ""
  /** The single additive hero aura sprite, behind every layer. */
  private auraSprite: Phaser.GameObjects.Sprite | null = null
  private auraTween: Phaser.Tweens.Tween | null = null

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    stats: CharacterStats,
    heroId = "warrior"
  ) {
    this.scene = scene
    this.heroId = heroId
    this.maxHp = Math.round(stats.hp)
    this.hp = this.maxHp
    this.def = stats.def
    this.moveSpeed = stats.moveSpeed
    this.atk = stats.atk
    this.attackSpeed = stats.attackSpeed
    this.critChance = stats.critChance
    this.critDmg = stats.critDmg
    this.pickupRadius = stats.pickupRadius

    this.layers = buildPlayerLayers(scene, heroId)
    this.animator = new PlayerAnimator(scene, this.layers)

    // The armor primitives live in their own sub-container, in the armor's depth slot (between
    // body and head), so a single filter outlines the armor as a whole.
    this.armorContainer = buildArmorGlowContainer(scene, this.layers.armor)
    this.container = scene.add.container(
      x,
      y,
      this.layers.all.flatMap((layer) =>
        layer === this.layers.armor ? [this.armorContainer] : layer.children
      ) as unknown as Phaser.GameObjects.GameObject[]
    )
    this.container.setDepth(10)
    this.container.setSize(BODY_RADIUS * 2, BODY_RADIUS * 2)
    scene.physics.add.existing(this.container)
    configureHeroBody(this.container.body as Phaser.Physics.Arcade.Body)

    // Equipped-weapon paper-doll sprite. Appended LAST so it renders above
    // the body/armor/head primitives but below any HUD (HUD lives outside
    // this container). Container.scaleX flips it for free when facing left.
    this.weaponSprite = scene.add.sprite(WEAPON_HAND_X, WEAPON_HAND_Y, "wpn_sword")
    this.weaponSprite.setScale(WEAPON_SPRITE_SCALE)
    this.weaponSprite.setVisible(false)
    this.container.add(this.weaponSprite)

    // Subtle perpetual sway/breathing — sells the weapon as a held object
    // rather than a static decal. Tween targets the sprite's local x/y/rot
    // so it composes with container.scaleX flip without extra work.
    this.weaponSwayTween = scene.tweens.add({
      targets: this.weaponSprite,
      y: { from: WEAPON_HAND_Y, to: WEAPON_HAND_Y - WEAPON_SWAY_Y_DELTA },
      rotation: { from: -WEAPON_SWAY_ROT * 0.5, to: WEAPON_SWAY_ROT },
      duration: WEAPON_SWAY_DURATION_MS,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })

    this.itemGlow = new HeroItemGlow(scene, this.weaponSprite, this.armorContainer)

    this.animator.initWeaponSprite(
      this.weaponSprite,
      this.weaponSwayTween,
      WEAPON_HAND_X,
      WEAPON_HAND_Y,
      WEAPON_SPRITE_SCALE
    )

    this.animator.update(0, false)
  }

  /**
   * Position update driven by the input vector. Clamps to world bounds
   * BEFORE writing to the container — the scene never touches x/y
   * directly, so this is the only place we reconcile movement.
   */
  move(
    vector: { x: number; y: number },
    deltaMs: number,
    worldMin: number,
    worldMax: number
  ): void {
    const moving = vector.x !== 0 || vector.y !== 0

    if (moving) {
      const length = Math.hypot(vector.x, vector.y)
      this.aimX = vector.x / length
      this.aimY = vector.y / length
    }

    if (vector.x !== 0) {
      this.facingX = vector.x >= 0 ? 1 : -1
      this.container.scaleX = this.facingX
      const body = this.container.body as Phaser.Physics.Arcade.Body | null
      if (body) body.offset.x = heroBodyOffsetX(BODY_RADIUS, this.facingX)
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

    this.animator.update(deltaMs, moving)

    if (this.hurtFlashMs > 0) {
      this.hurtFlashMs -= deltaMs
      if (this.hurtFlashMs <= 0) {
        this.container.alpha = 1
      }
    }
  }

  /** Trigger the one-shot attack clip with weapon-type-specific animation. */
  playAttack(aimY = this.aimY): void {
    this.animator.triggerAttack(this.currentWeaponType, aimY)
  }

  /** Exact (unsnapped) unit vector of the last movement; standing still keeps it. */
  getAimDirection(): { x: number; y: number } {
    return { x: this.aimX, y: this.aimY }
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
  applyStats(stats: CharacterStats): void {
    this.def = stats.def
    this.moveSpeed = stats.moveSpeed
    this.atk = stats.atk
    this.attackSpeed = stats.attackSpeed
    this.critChance = stats.critChance
    this.critDmg = stats.critDmg
    this.pickupRadius = stats.pickupRadius
    const nextMax = Math.round(stats.hp)
    if (nextMax !== this.maxHp) {
      const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1
      this.maxHp = nextMax
      this.hp = Math.min(this.maxHp, Math.round(nextMax * ratio))
    }
  }

  /**
   * Reads equipped gear from the game state snapshot and applies the
   * paper-doll's visual contract:
   *
   *   - body:   ALWAYS visible (warrior's torso/belt/face).
   *   - boots:  visible only when boots are equipped (tinted to their rarity).
   *   - armor:  visible only when an armor item is equipped.
   *   - head:   visible only when a helmet is equipped (tinted to its rarity).
   *   - weapon: visible only when a weapon is equipped.
   *   - amulet, ring and gloves drive no layer.
   *
   * Glow rules (feature 010, research R12):
   *   - Only the `weapon` and `armor` get an outline, each in its own level's step from +6.
   *   - Ring, amulet, helmet, gloves and boots never glow on the hero.
   *   - Dirty-check via `lastGlowKey` prevents redundant filter/tween churn;
   *     visibility / tint writes are always performed (they are cheap).
   *
   * This runs ONLY on state changes (via the subscribe() firehose),
   * never per-frame.
   */
  updateAppearance(snapshot: EquippedSnapshot): void {
    const { weapon: weaponItem, armor: armorItem, head, boots } = resolveAppearanceItems(snapshot)

    // ── Visibility + tint (cheap property writes — always run) ───────────
    this.applyLayer(armorItem, this.layers.armor)
    this.applyLayer(boots, this.layers.boots)
    this.applyLayer(head, this.layers.head)

    // Resolve equipped weapon → PNG sprite. Weapon layer is gone; the sprite
    // is the sole weapon visual. Body/armor/head primitives are unaffected.
    this.applyWeaponSprite(weaponItem)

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

  /**
   * Resolves the equipped weapon's WeaponType → texture key and shows/hides
   * the PNG sprite. Weapon primitives no longer exist — this sprite is the
   * only weapon visual.
   */
  private applyWeaponSprite(item: Item | null): void {
    const textureKey = item?.weaponType ? (WEAPON_TYPE_TEXTURE[item.weaponType] ?? null) : null

    if (textureKey === null) {
      this.weaponSprite.setVisible(false)
      this.currentWeaponTextureKey = null
      this.currentWeaponType = undefined
      return
    }

    if (this.currentWeaponTextureKey !== textureKey) {
      this.weaponSprite.setTexture(textureKey)
      this.currentWeaponTextureKey = textureKey
      this.currentWeaponType = item?.weaponType
      console.log(`[PaperDoll] hero=${this.heroId} texture=${textureKey}`)
    }
    this.weaponSprite.setAlpha(1).setVisible(true)
  }

  private applyLayer(
    item: Item | null,
    layer: { setVisible(v: boolean): void; setTint(c: number): void }
  ): void {
    if (!item) {
      layer.setVisible(false)
      return
    }
    layer.setVisible(true)
    layer.setTint(tintForRarity(item.rarity))
  }

  /**
   * Apply flat in-run stat bonuses (from skill cards). HP bonus also
   * raises current HP so the player isn't immediately damaged by their
   * own level-up.
   */
  addRunBonus(bonuses: StatBlock): void {
    if (bonuses.atk !== undefined) this.atk += bonuses.atk
    if (bonuses.def !== undefined) this.def += bonuses.def
    if (bonuses.moveSpeed !== undefined) this.moveSpeed += bonuses.moveSpeed
    if (bonuses.attackSpeed !== undefined) this.attackSpeed += bonuses.attackSpeed
    if (bonuses.critChance !== undefined) this.critChance += bonuses.critChance
    if (bonuses.critDmg !== undefined) this.critDmg += bonuses.critDmg
    if (bonuses.pickupRadius !== undefined) this.pickupRadius += bonuses.pickupRadius
    if (bonuses.hp !== undefined) {
      this.maxHp += bonuses.hp
      this.hp += bonuses.hp
    }
  }

  /**
   * Apply multiplicative in-run stat bonuses (e.g. +20% attack speed).
   * Each multiplier value is the fractional increase: 0.2 → ×1.2.
   */
  addRunMultiplier(multipliers: StatBlock): void {
    if (multipliers.atk !== undefined) this.atk *= 1 + multipliers.atk
    if (multipliers.def !== undefined) this.def *= 1 + multipliers.def
    if (multipliers.moveSpeed !== undefined) this.moveSpeed *= 1 + multipliers.moveSpeed
    if (multipliers.attackSpeed !== undefined) this.attackSpeed *= 1 + multipliers.attackSpeed
    if (multipliers.critChance !== undefined) this.critChance *= 1 + multipliers.critChance
    if (multipliers.critDmg !== undefined) this.critDmg *= 1 + multipliers.critDmg
    if (multipliers.pickupRadius !== undefined) this.pickupRadius *= 1 + multipliers.pickupRadius
    if (multipliers.hp !== undefined) {
      const bonus = Math.round(this.maxHp * multipliers.hp)
      this.maxHp += bonus
      this.hp += bonus
    }
  }

  getWorldPosition(): { x: number; y: number } {
    return { x: this.container.x, y: this.container.y }
  }

  // ── Hit flash ──────────────────────────────────────────────────────────────

  /**
   * Flashes the entire player solid white for `duration` ms to signal
   * incoming damage.  Overlapping hits reset the timer so the flash always
   * stays up for the full duration of the most recent hit.
   *
   * Strategy:
   *   - Layer children are Phaser shape objects (Rectangle / Circle / Polygon).
   *     Their color lives in `fillColor`, NOT in Phaser's tint pipeline.
   *     We snapshot each shape's `fillColor`, overwrite with white, then
   *     restore precisely from the snapshot on clear.
   *   - weaponSprite is a true Phaser.GameObjects.Sprite and supports the
   *     native setTintFill / clearTint API directly.
   */
  private triggerHitFlash(duration = 100): void {
    if (this.hitFlashTimer === null) {
      // Not currently flashing — capture current fill colors and go white.
      for (const layer of this.layers.all) {
        for (const child of layer.children) {
          const shape = child as unknown as { fillColor?: number }
          if (typeof shape.fillColor === "number") {
            this.hitFlashSnapshot.set(child, shape.fillColor)
            shape.fillColor = 0xffffff
          }
        }
      }
      this.weaponSprite.setTint(0xffffff).setTintFill()
    }
    // Already white — just extend the timer below; no re-snapshot needed.

    this.hitFlashTimer?.remove()
    this.hitFlashTimer = this.scene.time.delayedCall(duration, () => {
      this.clearHitFlash()
    })
  }

  /** Restores all layer shapes and the weapon sprite to their pre-flash colours. */
  private clearHitFlash(): void {
    for (const [child, color] of this.hitFlashSnapshot) {
      const shape = child as unknown as { fillColor: number }
      shape.fillColor = color
    }
    this.hitFlashSnapshot.clear()
    this.weaponSprite.clearTint()
    this.hitFlashTimer = null
  }

  destroy(): void {
    // Cancel any pending flash timer and restore colours before teardown so
    // pooled/restarted scenes never inherit a white-tinted player.
    if (this.hitFlashTimer) {
      this.hitFlashTimer.remove()
      this.clearHitFlash()
    }
    this.animator.destroy()

    // Stop the weapon sway tween before the container destroys the sprite —
    // a live tween targeting a released GameObject keeps ticking and throws.
    if (this.weaponSwayTween) {
      this.weaponSwayTween.stop()
      this.weaponSwayTween.remove()
      this.weaponSwayTween = null
    }

    // Remove the outline filters and stop their tweens, and destroy the aura sprite, before
    // container teardown to prevent dangling tween updates against released GameObjects.
    this.itemGlow.destroy()
    this.tearDownHeroAura()

    this.container.destroy()
  }
}
