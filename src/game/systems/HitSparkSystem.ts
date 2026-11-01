import type * as Phaser from "phaser"
import { BLOOD_FRAMES, EFFECTS_ATLAS_KEY } from "@/game/effects/effectAssets"
import {
  SPARK_DEPTH,
  SPARK_FPS,
  SPARK_FRAME_COUNT,
  SPARK_ORIGIN_X,
  SPARK_ORIGIN_Y,
  SPARK_POOL_SIZE,
  SPARK_SIZE_PX,
  SPARK_SPRAY_ANGLE_RAD,
} from "@/data/effectArt.config"

// Feature 019 T014 (contracts/hit-sparks.md, research R7, R8): the blood splash played on an arrow
// hit. A fixed pool is built once in the constructor (the only place that creates game objects);
// play, update and clear allocate nothing (Principle V). Frames are stepped here on the delta
// RunScene passes, not by Phaser animations or tweens, so the splashes pause and slow down with the
// game (the pattern of LightningEffectSystem).

const SPARK_DURATION_MS = (SPARK_FRAME_COUNT * 1000) / SPARK_FPS

interface SparkEntry {
  readonly sprite: Phaser.GameObjects.Sprite
  elapsedMs: number
  // The last frame set (0 at play, which sets the first frame).
  frameIndex: number
}

export class HitSparkSystem {
  // Slots [0, playingCount) are playing, the rest are free. Releasing swaps the entry with the last
  // playing one (no extra lists, no allocation).
  private readonly sparks: SparkEntry[]
  private playingCount = 0

  constructor(scene: Phaser.Scene) {
    // The sprite scale is relative to the source size of the splash frames.
    const sourceWidth = scene.textures.getFrame(EFFECTS_ATLAS_KEY, BLOOD_FRAMES[0]).realWidth
    const scale = SPARK_SIZE_PX / sourceWidth

    this.sparks = new Array<SparkEntry>(SPARK_POOL_SIZE)
    for (let index = 0; index < SPARK_POOL_SIZE; index++) {
      const sprite = scene.add.sprite(0, 0, EFFECTS_ATLAS_KEY, BLOOD_FRAMES[0])
      sprite.setOrigin(SPARK_ORIGIN_X, SPARK_ORIGIN_Y)
      sprite.setDepth(SPARK_DEPTH)
      sprite.setScale(scale)
      sprite.setActive(false)
      sprite.setVisible(false)
      this.sparks[index] = { sprite, elapsedMs: 0, frameIndex: 0 }
    }
  }

  /** One blood splash at (x, y), spraying along (dirX, dirY). False when the pool is full. */
  play(x: number, y: number, dirX: number, dirY: number): boolean {
    if (this.playingCount >= this.sparks.length) return false

    const entry = this.sparks[this.playingCount]
    this.playingCount++
    entry.elapsedMs = 0
    entry.frameIndex = 0
    const sprite = entry.sprite
    sprite.setPosition(x, y)
    sprite.setRotation(Math.atan2(dirY, dirX) - SPARK_SPRAY_ANGLE_RAD)
    sprite.setFrame(BLOOD_FRAMES[0])
    sprite.setAlpha(1)
    sprite.setActive(true)
    sprite.setVisible(true)
    return true
  }

  /** Advances every playing splash by `deltaMs`. A zero delta changes nothing. */
  update(deltaMs: number): void {
    if (deltaMs <= 0) return

    // Backwards, so a swap-remove only moves an entry that was already updated this frame.
    for (let index = this.playingCount - 1; index >= 0; index--) {
      const entry = this.sparks[index]
      entry.elapsedMs += deltaMs
      if (entry.elapsedMs >= SPARK_DURATION_MS) {
        this.release(index)
        continue
      }
      const framePosition = (entry.elapsedMs * SPARK_FPS) / 1000
      const frameIndex = Math.floor(framePosition)
      if (frameIndex !== entry.frameIndex) {
        entry.frameIndex = frameIndex
        entry.sprite.setFrame(BLOOD_FRAMES[frameIndex])
      }
      // The last frame fades out linearly.
      const lastFrameStart = SPARK_FRAME_COUNT - 1
      if (framePosition >= lastFrameStart) {
        entry.sprite.setAlpha(1 - (framePosition - lastFrameStart))
      }
    }
  }

  /** Hides every splash (run end, scene shutdown). */
  clear(): void {
    for (let index = this.playingCount - 1; index >= 0; index--) this.release(index)
  }

  private release(index: number): void {
    const entry = this.sparks[index]
    entry.sprite.setActive(false)
    entry.sprite.setVisible(false)
    const lastPlaying = this.playingCount - 1
    this.sparks[index] = this.sparks[lastPlaying]
    this.sparks[lastPlaying] = entry
    this.playingCount--
  }
}
