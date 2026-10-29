import type * as Phaser from "phaser"
import type { Poolable } from "@/game/pools/ObjectPool"
import type { ChestIdentity, ChestKind } from "@/types/save"

export const CHEST_TEXTURE = "chest_golden"
const CHEST_W = 32
const CHEST_H = 28
/** A mini-boss's small chest is drawn at this scale of a boss chest (feature 015 T023). */
export const MINI_CHEST_SCALE = 0.6

/**
 * Procedural golden chest texture — baked once, shared by all pool instances.
 * Brown body + gold band + padlock centre + corner rivets.
 */
export const ensureChestTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(CHEST_TEXTURE)) return
  const g = scene.make.graphics({ x: 0, y: 0 }, false)
  const cx = CHEST_W / 2

  // Lid
  g.fillStyle(0x8b5e25, 1)
  g.fillRoundedRect(2, 4, CHEST_W - 4, 11, { tl: 5, tr: 5, bl: 0, br: 0 })

  // Body
  g.fillStyle(0x7a4e1a, 1)
  g.fillRect(2, 14, CHEST_W - 4, CHEST_H - 16)

  // Hinge band
  g.fillStyle(0xd4a028, 1)
  g.fillRect(2, 13, CHEST_W - 4, 3)

  // Side straps
  g.fillStyle(0xc49020, 0.7)
  g.fillRect(7, 4, 3, CHEST_H - 6)
  g.fillRect(CHEST_W - 10, 4, 3, CHEST_H - 6)

  // Lock body
  g.fillStyle(0xd4a028, 1)
  g.fillRoundedRect(cx - 4, 15, 8, 7, 2)

  // Lock shackle
  g.lineStyle(2, 0xf0c040, 1)
  g.beginPath()
  g.arc(cx, 15, 3, Math.PI, 0)
  g.strokePath()

  // Lock keyhole
  g.fillStyle(0x3a2008, 1)
  g.fillCircle(cx, 17.5, 1.5)
  g.fillRect(cx - 0.75, 17.5, 1.5, 3)

  // Corner rivets
  g.fillStyle(0xf0c040, 1)
  g.fillCircle(4, 16, 1.8)
  g.fillCircle(CHEST_W - 4, 16, 1.8)
  g.fillCircle(4, CHEST_H - 4, 1.8)
  g.fillCircle(CHEST_W - 4, CHEST_H - 4, 1.8)

  // Outline
  g.lineStyle(1.5, 0x3a2008, 0.9)
  g.strokeRoundedRect(2, 4, CHEST_W - 4, 11, { tl: 5, tr: 5, bl: 0, br: 0 })
  g.strokeRect(2, 14, CHEST_W - 4, CHEST_H - 16)

  g.generateTexture(CHEST_TEXTURE, CHEST_W, CHEST_H)
  g.destroy()
}

/**
 * A pooled Chest that sits at its spawn position (a plain sprite, no physics body) until
 * BossDirector finds the hero within the pickup radius. On `open()` a brief scale-flash-fade
 * tween plays, then the completion callback fires so the caller can roll loot and release
 * the entity back to the pool.
 */
export class Chest implements Poolable {
  readonly sprite: Phaser.GameObjects.Sprite
  alive = false
  isOpen = false
  /**
   * Which chest of its kind this is, the stage time its boss died at, and the kind (research R3;
   * feature 015: a boss chest or the small chest of a mini-boss).
   */
  chestIndex = 0
  stageTimeMs = 0
  chestKind: ChestKind = "boss"

  /** Resting scale of this chest: 1 for a boss chest, `MINI_CHEST_SCALE` for a small one. */
  get baseScale(): number {
    return this.chestKind === "mini" ? MINI_CHEST_SCALE : 1
  }

  constructor(scene: Phaser.Scene) {
    ensureChestTexture(scene)

    const sprite = scene.add.sprite(0, 0, CHEST_TEXTURE)
    sprite.setDepth(5)
    sprite.setActive(false)
    sprite.setVisible(false)
    this.sprite = sprite
  }

  spawn(x: number, y: number, identity: ChestIdentity): void {
    this.alive = true
    this.chestIndex = identity.chestIndex
    this.stageTimeMs = identity.stageTimeMs
    this.chestKind = identity.chestKind
    this.isOpen = false
    const sprite = this.sprite
    sprite.setPosition(x, y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setAlpha(1)
    sprite.setScale(this.baseScale)
    sprite.clearTint()
  }

  /**
   * Plays the open animation, then calls `onComplete` after the tween finishes. `isOpen`
   * blocks a second open. Callers should roll loot and release the chest inside `onComplete`.
   */
  open(onComplete: () => void): void {
    if (this.isOpen) return
    this.isOpen = true

    this.sprite.scene.tweens.add({
      targets: this.sprite,
      scaleX: this.baseScale * 1.6,
      scaleY: this.baseScale * 1.6,
      alpha: 0,
      duration: 380,
      ease: "Cubic.Out",
      onComplete: () => onComplete(),
    })
  }

  reset(): void {
    this.alive = false
    this.isOpen = false
    this.chestKind = "boss"
    const sprite = this.sprite
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.setAlpha(1)
    sprite.setScale(1)
    sprite.clearTint()
  }
}
