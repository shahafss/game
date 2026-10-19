import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { Item, Rarity } from "@/types/item"
import type { GearDropIdentity, GearDropKind } from "@/types/save"
import { LOOT_MAGNET_SPEED } from "@/data/loot.config"

export const GEAR_DROP_TEXTURE = "gear_drop_gem"
const GEM_SIZE = 14

/**
 * White diamond gem texture — baked once and tinted per-instance with the
 * item's rarity colour so a single draw call serves all rarity tiers.
 */
export const ensureGearDropTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(GEAR_DROP_TEXTURE)) return
  const g = scene.make.graphics({ x: 0, y: 0 }, false)
  const cx = GEM_SIZE / 2
  const cy = GEM_SIZE / 2

  // Outer diamond — mid-grey so tint colour reads clearly
  g.fillStyle(0xcccccc, 1)
  g.fillTriangle(cx, 1, GEM_SIZE - 1, cy, cx, GEM_SIZE - 1) // right
  g.fillTriangle(1, cy, cx, 1, cx, GEM_SIZE - 1) // left

  // Inner bright highlight
  g.fillStyle(0xffffff, 0.85)
  g.fillTriangle(cx, 3, GEM_SIZE - 3, cy, cx, cy + 1)

  // Subtle outline
  g.lineStyle(1, 0x888888, 0.4)
  g.beginPath()
  g.moveTo(cx, 1)
  g.lineTo(GEM_SIZE - 1, cy)
  g.lineTo(cx, GEM_SIZE - 1)
  g.lineTo(1, cy)
  g.closePath()
  g.strokePath()

  g.generateTexture(GEAR_DROP_TEXTURE, GEM_SIZE, GEM_SIZE)
  g.destroy()
}

/** Tint colour applied to the drop sprite based on the item's rarity. */
export const RARITY_TINT: Record<Rarity, number> = {
  common: 0xb5a992,
  uncommon: 0x6ea74a,
  rare: 0x5b92c4,
  epic: 0xa876d8,
  legendary: 0xe8a23a,
}

/** Lifecycle state of a ground drop (data-model "GearDrop state"). */
export type GearDropState = "spilling" | "grounded" | "pulled" | "victoryPulled" | "collected"

/**
 * A ground-placed gear item pickup. A plain sprite (no physics body): GearDropSystem decides
 * by distance to the hero when it is pulled and collected.
 *
 * Lifecycle:
 *   spawn(x, y, item, identity)  →  hero within pickup radius  →  startPull()  →  collect(onComplete)  →  pool.release()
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
  wave = 1
  /** Homing speed in px/s while pulled. */
  pullSpeed = LOOT_MAGNET_SPEED
  /** Where a spilling drop will land; read by the snapshot iterator while it flies. */
  landingX = 0
  landingY = 0

  constructor(scene: Phaser.Scene) {
    ensureGearDropTexture(scene)

    const sprite = scene.add.sprite(0, 0, GEAR_DROP_TEXTURE)
    sprite.setDepth(4)
    sprite.setActive(false)
    sprite.setVisible(false)
    this.sprite = sprite
  }

  get isCollected(): boolean {
    return this.state === "collected"
  }

  spawn(x: number, y: number, item: Item, identity: GearDropIdentity): void {
    this.alive = true
    this.state = "grounded"
    this.item = item
    this.dropKind = identity.dropKind
    this.dropIndex = identity.dropIndex
    this.wave = identity.wave
    this.pullSpeed = LOOT_MAGNET_SPEED
    this.landingX = x
    this.landingY = y

    const sprite = this.sprite
    sprite.setPosition(x, y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setAlpha(1)
    sprite.setScale(1)
    sprite.setTint(RARITY_TINT[item.rarity])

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
        this.startBob()
      },
    })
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
      scaleX: 1.8,
      scaleY: 1.8,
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
    this.pullSpeed = LOOT_MAGNET_SPEED

    const sprite = this.sprite
    sprite.scene?.tweens?.killTweensOf(sprite)
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.setAlpha(1)
    sprite.setScale(1)
    sprite.clearTint()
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
