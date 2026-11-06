import type * as Phaser from "phaser"
import { getGlowStep, type GlowStep } from "@/styles/tokens"

/**
 * Item outline for the hero's weapon and armor (feature 010 R12, reworked in feature 017 R11): one
 * real Phaser 4 Glow filter on the weapon sprite and one on the rig's armor glow copy (knockout, so
 * only the outline shows; the copy sits directly below the Head and Face and above the other
 * parts), each in its own item level's glow step. Phaser-free at import time so the rules can be
 * unit-tested with mocks.
 */

/** The Glow filter's quality and distance are fixed when it is created (`phaser.d.ts` addGlow). */
export const ITEM_GLOW_QUALITY = 6
export const ITEM_GLOW_DISTANCE = 10

/**
 * The armor copy's Glow `scale`. The weapon's filter works at the weapon PNG's own resolution
 * (256 px, drawn at a smaller scale), so its Glow `scale` is 1 / the weapon's base scale
 * (`HeroRig.weaponBaseScale`, read at each rebuild because it changes with the weapon type, never
 * the live scale, which the staff pulse changes): both outlines then have the same width.
 */
const ARMOR_GLOW_SCALE = 1

type GlowTarget = Phaser.GameObjects.Sprite | Phaser.GameObjects.Container

interface ActiveGlow {
  target: GlowTarget
  filter: Phaser.Filters.Glow
  tween: Phaser.Tweens.Tween
}

/** The Archer's thrown bow (feature 027): its sprite and its constant draw scale. */
export interface ExtraWeapon {
  sprite: Phaser.GameObjects.Sprite
  scale: number
}

/**
 * Owns the weapon and armor Glow filters and their pulse tweens. `apply` is called only when the
 * glow key changes (`heroItemGlowKey`), never per frame; it tears the old filters down first.
 */
export class HeroItemGlow {
  private readonly scene: Phaser.Scene
  private readonly weaponSprite: Phaser.GameObjects.Sprite
  private readonly armorContainer: Phaser.GameObjects.Container
  private readonly weaponBaseScale: () => number
  private readonly extraWeapon: ExtraWeapon | undefined
  private weaponGlow: ActiveGlow | null = null
  private extraWeaponGlow: ActiveGlow | null = null
  private armorGlow: ActiveGlow | null = null

  constructor(
    scene: Phaser.Scene,
    weaponSprite: Phaser.GameObjects.Sprite,
    armorContainer: Phaser.GameObjects.Container,
    weaponBaseScale: () => number,
    extraWeapon?: ExtraWeapon
  ) {
    this.scene = scene
    this.weaponSprite = weaponSprite
    this.armorContainer = armorContainer
    this.weaponBaseScale = weaponBaseScale
    this.extraWeapon = extraWeapon
  }

  /** Rebuilds both outlines for the item levels (0 for an empty slot); below +6 there is none. */
  apply(weaponLevel: number, armorLevel: number): void {
    this.tearDown()

    const weaponStep = getGlowStep(weaponLevel)
    if (weaponStep) {
      this.weaponGlow = this.addGlow(
        this.weaponSprite,
        weaponStep,
        1 / this.weaponBaseScale(),
        false
      )
      // The thrown bow shows the same outline in flight (feature 027, FR-020)
      if (this.extraWeapon) {
        this.extraWeaponGlow = this.addGlow(
          this.extraWeapon.sprite,
          weaponStep,
          1 / this.extraWeapon.scale,
          false
        )
      }
    }

    const armorStep = getGlowStep(armorLevel)
    // Knockout: the copy itself is not drawn, only its outline around the armor shows (the copy sits
    // directly below the Head and Face)
    if (armorStep)
      this.armorGlow = this.addGlow(this.armorContainer, armorStep, ARMOR_GLOW_SCALE, true)
    // The glow copy is drawn only while an armor outline is active (research R11)
    this.armorContainer.setVisible(this.armorGlow !== null)
  }

  /** Removes both filters and stops both tweens. Safe to call more than once. */
  destroy(): void {
    this.tearDown()
    this.armorContainer.setVisible(false)
  }

  private addGlow(
    target: GlowTarget,
    step: GlowStep,
    glowScale: number,
    knockout: boolean
  ): ActiveGlow | null {
    target.enableFilters()
    const filters = target.filters
    if (!filters) return null

    const filter = filters.internal.addGlow(
      step.phaserColor,
      step.outlineStrengthMin,
      0,
      glowScale,
      knockout,
      ITEM_GLOW_QUALITY,
      ITEM_GLOW_DISTANCE
    )
    // Without this the outer glow is clipped at the object's bounds.
    filter.setPaddingOverride(null)

    const tween = this.scene.tweens.add({
      targets: filter,
      outerStrength: step.outlineStrengthMax,
      duration: step.durationMs,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })
    return { target, filter, tween }
  }

  private tearDown(): void {
    this.removeGlow(this.weaponGlow)
    this.weaponGlow = null
    this.removeGlow(this.extraWeaponGlow)
    this.extraWeaponGlow = null
    this.removeGlow(this.armorGlow)
    this.armorGlow = null
  }

  private removeGlow(glow: ActiveGlow | null): void {
    if (!glow) return
    glow.tween.stop()
    glow.tween.remove()
    glow.target.filters?.internal.remove(glow.filter)
  }
}
