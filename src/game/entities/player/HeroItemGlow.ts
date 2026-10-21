import type * as Phaser from "phaser"
import { getGlowStep, type GlowStep } from "@/styles/tokens"
import { WALK_BOB_PX, WALK_SWAY_PX } from "./PlayerAnimator"
import { getLayerHalfExtent, type PlayerLayer } from "./PlayerLayers"

/**
 * Item outline for the hero's weapon and armor (feature 010, research R12): one real Phaser 4
 * Glow filter on the weapon sprite and one on the armor sub-container, each in its own item
 * level's glow step. Phaser-free at import time so the rules can be unit-tested with mocks.
 */

/** The Glow filter's quality and distance are fixed when it is created (`phaser.d.ts` addGlow). */
export const ITEM_GLOW_QUALITY = 6
export const ITEM_GLOW_DISTANCE = 10

/**
 * PNGs are 256×256 icon assets. 0.3 → ~77px which is ~1.75× the player body
 * height (44px), giving a clearly visible held-weapon silhouette without
 * dwarfing the character. Tune downward if it feels too large in practice.
 */
export const WEAPON_SPRITE_SCALE = 0.3

/**
 * The weapon's filter works at the PNG's own resolution, so its Glow `scale` undoes the sprite
 * scale: a weapon and an armor at the same level then have the same on-screen outline width.
 */
const WEAPON_GLOW_SCALE = 1 / WEAPON_SPRITE_SCALE
const ARMOR_GLOW_SCALE = 1

/** The stroke width of the armor shapes, in pixels, on each side. */
const ARMOR_STROKE_PX = 1

type GlowTarget = Phaser.GameObjects.Sprite | Phaser.GameObjects.Container

interface ActiveGlow {
  target: GlowTarget
  filter: Phaser.Filters.Glow
  tween: Phaser.Tweens.Tween
}

/**
 * Builds the sub-container that holds the armor layer's primitives, at (0,0) of the player
 * container. It is sized here, before any filter can be enabled on it: a container starts at
 * 0x0, and enabling filters on a 0-size object switches them to the full-screen context for
 * good (`Filters.js` `enableFilters`). The size is symmetric about the origin (a Container's
 * origin is its centre) and covers the armor shapes, their stroke and the animator's bob and sway.
 */
export const buildArmorGlowContainer = (
  scene: Phaser.Scene,
  armorLayer: PlayerLayer
): Phaser.GameObjects.Container => {
  const { halfWidth, halfHeight } = getLayerHalfExtent(armorLayer)
  const container = scene.add.container(
    0,
    0,
    armorLayer.children as unknown as Phaser.GameObjects.GameObject[]
  )
  container.setSize(
    2 * (halfWidth + ARMOR_STROKE_PX + WALK_SWAY_PX),
    2 * (halfHeight + ARMOR_STROKE_PX + WALK_BOB_PX)
  )
  return container
}

/**
 * Owns the weapon and armor Glow filters and their pulse tweens. `apply` is called only when the
 * glow key changes (`heroItemGlowKey`), never per frame; it tears the old filters down first.
 */
export class HeroItemGlow {
  private readonly scene: Phaser.Scene
  private readonly weaponSprite: Phaser.GameObjects.Sprite
  private readonly armorContainer: Phaser.GameObjects.Container
  private weaponGlow: ActiveGlow | null = null
  private armorGlow: ActiveGlow | null = null

  constructor(
    scene: Phaser.Scene,
    weaponSprite: Phaser.GameObjects.Sprite,
    armorContainer: Phaser.GameObjects.Container
  ) {
    this.scene = scene
    this.weaponSprite = weaponSprite
    this.armorContainer = armorContainer
  }

  /** Rebuilds both outlines for the item levels (0 for an empty slot); below +6 there is none. */
  apply(weaponLevel: number, armorLevel: number): void {
    this.tearDown()

    const weaponStep = getGlowStep(weaponLevel)
    if (weaponStep) this.weaponGlow = this.addGlow(this.weaponSprite, weaponStep, WEAPON_GLOW_SCALE)

    const armorStep = getGlowStep(armorLevel)
    if (armorStep) this.armorGlow = this.addGlow(this.armorContainer, armorStep, ARMOR_GLOW_SCALE)
  }

  /** Removes both filters and stops both tweens. Safe to call more than once. */
  destroy(): void {
    this.tearDown()
  }

  private addGlow(target: GlowTarget, step: GlowStep, glowScale: number): ActiveGlow | null {
    target.enableFilters()
    const filters = target.filters
    if (!filters) return null

    const filter = filters.internal.addGlow(
      step.phaserColor,
      step.outlineStrengthMin,
      0,
      glowScale,
      false,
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
