import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { Item } from "@/types/item"
import type { GroundDropArt, ItemArtKey } from "@/types/itemArt"
import type { MaterialId } from "@/types/material"
import type { GearDropIdentity, GearDropKind } from "@/types/save"
import { LOOT_MAGNET_SPEED } from "@/data/loot.config"
import {
  AURA_DISTANCE,
  AURA_QUALITY,
  AURA_SCALE,
  AURA_STRENGTH,
  CHEST_SPILL_REST_MS,
  LOOT_DISPLAY_PX,
  LOOT_TEXTURE_PX,
} from "@/data/groundLoot.config"
import { auraColorNumberOf, groundArtKey } from "@/itemArt/aura"

/** Phaser texture key of the run's loot atlas (one frame per art key). */
export const LOOT_ATLAS_KEY = "item_loot"
const FALLBACK_FRAME: ItemArtKey = "fallback"
const AURA_INITIAL_COLOR = 0xffffff
const COLLECT_SCALE_FACTOR = 1.8

interface ItemArt {
  kind: "item"
  baseId: string
  rarity: Item["rarity"]
  /** The item's upgrade level (feature 026, FR-016); 0 when there is no item. */
  level: number
}

interface MaterialArt {
  kind: "material"
  material: MaterialId
}

/** Lifecycle state of a ground drop (data-model "GearDrop state"). */
export type GearDropState = "spilling" | "grounded" | "pulled" | "victoryPulled" | "collected"

/**
 * A ground-placed gear item pickup. A plain sprite (no physics body): GearDropSystem decides
 * by distance to the hero when it is pulled and collected.
 *
 * Lifecycle:
 *   spawn(x, y, item, identity, material)  →  hero within pickup radius  →  startPull()  →  collect(onComplete)  →  pool.release()
 *   spawn + startSpill(...)  →  lands  →  grounded (same as above)
 */
export class GearDrop implements Poolable {
  readonly sprite: Phaser.GameObjects.Sprite
  alive = false
  state: GearDropState = "grounded"
  item: Item | null = null
  /** What the server must be told when this drop is picked up (a chest spill: nothing). */
  dropKind: GearDropKind = "gear"
  dropIndex = 0
  stageTimeMs = 0
  /** Homing speed in px/s while pulled. */
  pullSpeed = LOOT_MAGNET_SPEED
  /**
   * Game time a landed chest spill still has to rest before it can be picked up (feature 025
   * T031). 0 for every other drop; counted down by `GearDropSystem.update`.
   */
  restRemainingMs = 0
  /** Where a spilling drop will land; read by the snapshot iterator while it flies. */
  landingX = 0
  landingY = 0
  /**
   * The material of a stone, Purity Stone or scroll drop (a scroll's rank is known from spawn), or
   * of a chest-spilled material; null for an item drop.
   */
  material: MaterialId | null = null
  /** What the drop shows; one of the two objects below, written at spawn (no allocation). */
  art: GroundDropArt
  /** Increases on every `spawn`, so a tooltip can tell a re-used drop from the one it opened on. */
  spawnSerial = 0
  /** Display scale of the picture on the ground; the collect flash scales from it. */
  readonly baseScale = LOOT_DISPLAY_PX / LOOT_TEXTURE_PX

  private readonly itemArt: ItemArt = {
    kind: "item",
    baseId: "",
    rarity: "common",
    level: 0,
  }
  private readonly materialArt: MaterialArt = { kind: "material", material: "scroll_low" }
  private readonly atlas: Phaser.Textures.Texture
  private readonly glow: Phaser.Filters.Glow | null

  constructor(scene: Phaser.Scene) {
    const sprite = scene.add.sprite(0, 0, LOOT_ATLAS_KEY, FALLBACK_FRAME)
    sprite.setDepth(4)
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.setScale(this.baseScale)
    this.sprite = sprite
    this.art = this.itemArt
    this.atlas = scene.textures.get(LOOT_ATLAS_KEY)

    // One Glow filter per pooled drop, created once (quality and distance cannot change later).
    // Without the padding override the glow would be clipped at the frame's bounds.
    sprite.enableFilters()
    const filters = sprite.filters
    this.glow = filters
      ? filters.internal.addGlow(
          AURA_INITIAL_COLOR,
          AURA_STRENGTH,
          0,
          AURA_SCALE,
          false,
          AURA_QUALITY,
          AURA_DISTANCE
        )
      : null
    this.glow?.setPaddingOverride(null)
  }

  get isCollected(): boolean {
    return this.state === "collected"
  }

  /** False for a drop spawned with neither an item nor a material: it has nothing to name. */
  get hasArt(): boolean {
    return this.item !== null || this.material !== null
  }

  /** A stone or Purity Stone drop holds no item (feature 011). */
  get isStone(): boolean {
    return this.dropKind === "stone" || this.dropKind === "purity"
  }

  /**
   * `item` is null for a `stone`, `purity` or `scroll` drop; `material` is null for an item drop.
   */
  spawn(
    x: number,
    y: number,
    item: Item | null,
    identity: GearDropIdentity,
    material: MaterialId | null
  ): void {
    this.alive = true
    this.spawnSerial++
    this.material = material
    this.state = "grounded"
    this.item = item
    this.dropKind = identity.dropKind
    this.dropIndex = identity.dropIndex
    this.stageTimeMs = identity.stageTimeMs
    this.pullSpeed = LOOT_MAGNET_SPEED
    this.restRemainingMs = 0
    this.landingX = x
    this.landingY = y

    const sprite = this.sprite
    sprite.setPosition(x, y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setAlpha(1)
    sprite.setScale(this.baseScale)

    if (item !== null) {
      this.itemArt.baseId = item.baseId
      this.itemArt.rarity = item.rarity
      this.itemArt.level = item.level
      this.art = this.itemArt
    } else if (material !== null) {
      this.materialArt.material = material
      this.art = this.materialArt
    } else {
      // Nothing to show (should not happen): never keep the previous spawn's picture or art.
      this.itemArt.baseId = ""
      this.itemArt.rarity = "common"
      this.itemArt.level = 0
      this.art = this.itemArt
      sprite.setFrame(FALLBACK_FRAME)
      if (this.glow) this.glow.active = false
      this.startBob()
      return
    }
    const artKey = groundArtKey(this.art)
    sprite.setFrame(this.atlas.has(artKey) ? artKey : FALLBACK_FRAME)
    const auraColor = auraColorNumberOf(this.art)
    if (this.glow) {
      this.glow.active = auraColor !== null
      if (auraColor !== null) this.glow.color = auraColor
    }

    this.startBob()
  }

  /**
   * Flies a freshly spawned drop from (fromX, fromY) to (toX, toY). It cannot be pulled until it
   * lands (GearDropSystem then sees it as grounded).
   */
  startSpill(fromX: number, fromY: number, toX: number, toY: number, durationMs: number): void {
    this.state = "spilling"
    this.landingX = toX
    this.landingY = toY

    const sprite = this.sprite
    sprite.scene.tweens.killTweensOf(sprite)
    sprite.setPosition(fromX, fromY)
    sprite.scene.tweens.add({
      targets: sprite,
      x: toX,
      y: toY,
      duration: durationMs,
      ease: "Quad.Out",
      onComplete: () => {
        this.state = "grounded"
        this.restRemainingMs = CHEST_SPILL_REST_MS
        this.startBob()
      },
    })
  }

  /**
   * Moves the drop to (x, y). The idle bob tween records its start `y` once and would write the old
   * one back next frame, so it is killed and, for a grounded drop, restarted around the new spot.
   */
  moveTo(x: number, y: number): void {
    const sprite = this.sprite
    sprite.scene.tweens.killTweensOf(sprite)
    sprite.setPosition(x, y)
    this.landingX = x
    this.landingY = y
    if (this.state === "grounded") this.startBob()
  }

  /** Switches to homing on the hero (stops the bob). */
  startPull(): void {
    this.state = "pulled"
    this.pullSpeed = LOOT_MAGNET_SPEED
    this.sprite.scene.tweens.killTweensOf(this.sprite)
  }

  /** Switches to homing on the hero at `speed` px/s regardless of distance (victory collect). */
  startVictoryPull(speed: number): void {
    this.state = "victoryPulled"
    this.pullSpeed = speed
    this.sprite.scene.tweens.killTweensOf(this.sprite)
  }

  /**
   * Plays the collect flash, then calls `onComplete`. The caller marks the drop `collected`
   * and reports the loot first; `onComplete` only releases the entity.
   */
  collect(onComplete: () => void): void {
    this.sprite.scene.tweens.killTweensOf(this.sprite)
    this.sprite.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.baseScale * COLLECT_SCALE_FACTOR,
      scaleY: this.baseScale * COLLECT_SCALE_FACTOR,
      alpha: 0,
      duration: 220,
      ease: "Cubic.Out",
      onComplete: () => onComplete(),
    })
  }

  reset(): void {
    this.alive = false
    this.state = "grounded"
    this.item = null
    this.material = null
    this.itemArt.level = 0
    this.pullSpeed = LOOT_MAGNET_SPEED
    this.restRemainingMs = 0

    const sprite = this.sprite
    sprite.scene?.tweens?.killTweensOf(sprite)
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.setAlpha(1)
    sprite.setScale(this.baseScale)
  }

  // Float/bob tween loop around the current position
  private startBob(): void {
    const sprite = this.sprite
    sprite.scene.tweens.add({
      targets: sprite,
      y: sprite.y - 5,
      duration: 900,
      ease: "Sine.InOut",
      yoyo: true,
      repeat: -1,
    })
  }
}
