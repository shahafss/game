import type * as Phaser from "phaser"
import { SLASH_FRAMES, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  SLASH_DEPTH,
  SLASH_FPS,
  SLASH_FRAME_COUNT,
  SLASH_ORIGIN_X,
  SLASH_ORIGIN_Y,
  SLASH_POOL_SIZE,
} from "@/data/effectArt.config"
import { SWORD_SLASH_TIMING } from "@/data/heroArt.config"
import { writeSlashPlacement, type SlashPlacement } from "@/data/swordSlash.rules"
import type { Facing } from "@/types/heroArt"
import type { SwordSlashEffects } from "@/game/systems/attacks/AttackStrategy"

// Feature 023 T008 (contracts/sword-slash.md "SwordSlashSystem", research R3, R5): the fire slash
// of the sword's basic attack. A fixed pool is built once in the constructor (the only place that
// creates game objects); play, update and clear allocate nothing (Principle V). Frames are stepped
// here on the delta RunScene passes, not by Phaser animations or tweens, so the slash pauses and
// slows down with the game (the pattern of HitSparkSystem). A slash stays hidden for the sword
// swing's wind-up, then plays all its frames while following the hero.

const SLASH_DURATION_MS = (SLASH_FRAME_COUNT * 1000) / SLASH_FPS

// What the slash follows: the hero's container. Read again on every update.
interface SlashAnchor {
  readonly x: number
  readonly y: number
}

interface SlashEntry {
  readonly sprite: Phaser.GameObjects.Sprite
  anchor: SlashAnchor | null
  // Negative while the slash waits for the sword's slash to start; 0 when it is shown.
  elapsedMs: number
  // The last frame set (-1 until the first frame is set when the slash shows).
  frameIndex: number
}

export class SwordSlashSystem implements SwordSlashEffects {
  // Slots [0, playingCount) are playing, the rest are free. Releasing swaps the entry with the last
  // playing one (no extra lists, no allocation).
  private readonly slashes: SlashEntry[]
  private playingCount = 0
  // The frame's source width in texture pixels, read once.
  private readonly sourceWidth: number
  // Scratch for the placement rule, created once.
  private readonly placement: SlashPlacement = { rotation: 0, scaleX: 0, scaleY: 0 }

  constructor(scene: Phaser.Scene) {
    this.sourceWidth = scene.textures.getFrame(EFFECTS_ATLAS_KEY, SLASH_FRAMES[0]).realWidth

    this.slashes = new Array<SlashEntry>(SLASH_POOL_SIZE)
    for (let index = 0; index < SLASH_POOL_SIZE; index++) {
      const sprite = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, SLASH_FRAMES[0])
      sprite.setOrigin(SLASH_ORIGIN_X, SLASH_ORIGIN_Y)
      sprite.setDepth(SLASH_DEPTH)
      sprite.setActive(false)
      sprite.setVisible(false)
      this.slashes[index] = { sprite, anchor: null, elapsedMs: 0, frameIndex: -1 }
    }
  }

  /** One fire slash for a sword attack. False when the pool is full (skipped). */
  play(
    anchor: SlashAnchor,
    aimX: number,
    aimY: number,
    facing: Facing,
    range: number,
    arcDeg: number
  ): boolean {
    if (this.playingCount >= this.slashes.length) return false

    const entry = this.slashes[this.playingCount]
    this.playingCount++
    writeSlashPlacement(aimX, aimY, facing, range, arcDeg, this.sourceWidth, this.placement)
    entry.anchor = anchor
    entry.elapsedMs = -SWORD_SLASH_TIMING.windUpMs
    entry.frameIndex = -1
    const sprite = entry.sprite
    sprite.setRotation(this.placement.rotation)
    sprite.setScale(this.placement.scaleX, this.placement.scaleY)
    sprite.setFrame(SLASH_FRAMES[0])
    sprite.setPosition(anchor.x, anchor.y)
    sprite.setActive(true)
    sprite.setVisible(false)
    return true
  }

  /** Advances every playing slash by `deltaMs`. A zero delta changes nothing. */
  update(deltaMs: number): void {
    if (deltaMs <= 0) return

    // Backwards, so a swap-remove only moves an entry that was already updated this frame.
    for (let index = this.playingCount - 1; index >= 0; index--) {
      const entry = this.slashes[index]
      entry.elapsedMs += deltaMs
      if (entry.elapsedMs >= SLASH_DURATION_MS) {
        this.release(index)
        continue
      }
      // Still waiting for the sword's slash to start.
      if (entry.elapsedMs < 0) continue

      const sprite = entry.sprite
      const anchor = entry.anchor
      if (anchor !== null) sprite.setPosition(anchor.x, anchor.y)
      if (!sprite.visible) sprite.setVisible(true)
      const frameIndex = Math.floor((entry.elapsedMs * SLASH_FPS) / 1000)
      if (frameIndex !== entry.frameIndex) {
        entry.frameIndex = frameIndex
        sprite.setFrame(SLASH_FRAMES[frameIndex])
      }
    }
  }

  /** Hides every slash and drops the anchors (run end, scene shutdown). */
  clear(): void {
    for (let index = this.playingCount - 1; index >= 0; index--) this.release(index)
  }

  private release(index: number): void {
    const entry = this.slashes[index]
    entry.sprite.setActive(false)
    entry.sprite.setVisible(false)
    entry.anchor = null
    const lastPlaying = this.playingCount - 1
    this.slashes[index] = this.slashes[lastPlaying]
    this.slashes[lastPlaying] = entry
    this.playingCount--
  }
}
