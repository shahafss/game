import type * as Phaser from "phaser"
import { CHEST_TEXTURE, ensureChestTexture } from "@/game/entities/Chest"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"
import {
  SKILL_CHEST_BOSS_PHASES,
  SKILL_CHEST_OFFSET_PX,
  SKILL_CHEST_POOL_SIZE,
  SKILL_CHEST_TINT,
} from "@/data/skillChest.config"
import type { Player } from "@/game/entities/Player"
import type { SkillChestLootSnapshot } from "@/types/save"

/** What the system needs of the level-up director (kept narrow so tests pass a stub). */
export interface SkillChestOpener {
  readonly canOpenSkillChest: boolean
  openSkillChest(): void
}

const CHEST_DEPTH = 5
/** The soft pulse of a resting chest: scale peak and half-period. */
const PULSE_SCALE = 1.12
const PULSE_HALF_PERIOD_MS = 700

/**
 * SkillChestSystem — the boss skill chests on the ground (feature 028, research R9). A small
 * fixed pool of tinted chest sprites with no physics body. A chest within the hero's pickup
 * radius opens when the director allows it: the chest is freed FIRST, then `openSkillChest()`
 * runs, so the snapshot the director takes never lists the chest being opened (plan review C1).
 * A chest that cannot open yet stays on the ground and is tried again on the next update.
 */
export class SkillChestSystem {
  private readonly scene: Phaser.Scene
  private readonly player: Player
  private readonly director: SkillChestOpener
  private readonly sprites: Phaser.GameObjects.Sprite[] = []
  private obstacles: ObstacleField | null = null
  // Scratch output of resolveDropPoint: no allocation per chest.
  private readonly dropPoint = { x: 0, y: 0 }

  constructor(scene: Phaser.Scene, player: Player, director: SkillChestOpener) {
    this.scene = scene
    this.player = player
    this.director = director
    ensureChestTexture(scene)
    for (let slot = 0; slot < SKILL_CHEST_POOL_SIZE; slot++) {
      const sprite = scene.add.sprite(0, 0, CHEST_TEXTURE)
      sprite.setDepth(CHEST_DEPTH)
      sprite.setActive(false)
      sprite.setVisible(false)
      this.sprites.push(sprite)
    }
  }

  /** Drops a chest next to a killed boss; only the first and second boss drop one (FR-020). */
  dropForBoss(bossIndex: 1 | 2 | 3, x: number, y: number): void {
    if (!SKILL_CHEST_BOSS_PHASES.includes(bossIndex)) return
    this.place(x + SKILL_CHEST_OFFSET_PX, y, true)
  }

  /** Opens at most the chests the director allows: a chest in pickup range is freed, then opened. */
  update(): void {
    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const pickupRadiusSq = this.player.pickupRadius * this.player.pickupRadius
    for (let i = 0; i < this.sprites.length; i++) {
      const sprite = this.sprites[i]
      if (!sprite.active) continue
      if (!this.director.canOpenSkillChest) return
      const dx = heroX - sprite.x
      const dy = heroY - sprite.y
      if (dx * dx + dy * dy > pickupRadiusSq) continue
      this.free(sprite)
      this.director.openSkillChest()
    }
  }

  /** The chests on the ground, for the heartbeat snapshot. A new array every call. */
  snapshot(): ReadonlyArray<SkillChestLootSnapshot> {
    const chests: SkillChestLootSnapshot[] = []
    for (const sprite of this.sprites) {
      if (sprite.active) chests.push({ type: "skillChest", x: sprite.x, y: sprite.y })
    }
    return chests
  }

  /**
   * Feature 043: appends the [x, y] of every skill chest on the ground to `out` from index `count` on, stops when `out` is full and
   * returns the new count. Read-only and allocation-free; the heal placement keeps clear of them.
   */
  writeChestPoints(out: Float32Array, count: number): number {
    let written = count
    for (let i = 0; i < this.sprites.length && written * 2 + 1 < out.length; i++) {
      const sprite = this.sprites[i]
      if (!sprite.active) continue
      out[written * 2] = sprite.x
      out[written * 2 + 1] = sprite.y
      written++
    }
    return written
  }

  /** Resume path: puts the saved chests back on the ground, without the drop pop-in. */
  restore(chests: ReadonlyArray<SkillChestLootSnapshot>): void {
    for (const chest of chests) this.place(chest.x, chest.y, false)
  }

  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /** Moves every ground chest out of the active obstacles (an arena that gave them back). */
  resolveObstacles(): void {
    const field = this.obstacles
    if (field === null) return
    const point = this.dropPoint
    for (const sprite of this.sprites) {
      if (!sprite.active) continue
      if (resolveDropPoint(field, sprite.x, sprite.y, point)) sprite.setPosition(point.x, point.y)
    }
  }

  /** Frees every chest (run end and shutdown). */
  clear(): void {
    for (const sprite of this.sprites) this.free(sprite)
  }

  // ─── private ──────────────────────────────────────────────────────────────

  /** Shows a chest at the obstacle-resolved point; ignored when the pool is full. */
  private place(x: number, y: number, popIn: boolean): void {
    const sprite = this.sprites.find((candidate) => !candidate.active)
    if (!sprite) return
    const point = this.dropPoint
    point.x = x
    point.y = y
    if (this.obstacles !== null) resolveDropPoint(this.obstacles, x, y, point)
    sprite.setPosition(point.x, point.y)
    sprite.setActive(true)
    sprite.setVisible(true)
    sprite.setAlpha(1)
    sprite.setTint(SKILL_CHEST_TINT)
    sprite.setScale(popIn ? 0.15 : 1)
    if (popIn) {
      this.scene.tweens.add({
        targets: sprite,
        scaleX: 1,
        scaleY: 1,
        duration: 340,
        ease: "Back.Out",
        onComplete: () => this.startPulse(sprite),
      })
    } else {
      this.startPulse(sprite)
    }
  }

  private startPulse(sprite: Phaser.GameObjects.Sprite): void {
    // The chest may have been freed or picked up while it popped in.
    if (!sprite.active) return
    this.scene.tweens.add({
      targets: sprite,
      scaleX: PULSE_SCALE,
      scaleY: PULSE_SCALE,
      duration: PULSE_HALF_PERIOD_MS,
      yoyo: true,
      repeat: -1,
      ease: "Sine.InOut",
    })
  }

  private free(sprite: Phaser.GameObjects.Sprite): void {
    if (!sprite.active) return
    this.scene.tweens.killTweensOf(sprite)
    sprite.setActive(false)
    sprite.setVisible(false)
    sprite.setScale(1)
    sprite.clearTint()
  }
}
