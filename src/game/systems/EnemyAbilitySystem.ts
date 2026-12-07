import type * as Phaser from "phaser"
import { scaleEnemyStats } from "@/data/enemies.config"
import { SPAWN_WORLD_PAD_PX, clampToSpawnArea } from "@/data/spawnPoints.rules"
import { WORLD_MAX_PX, WORLD_MIN_PX } from "@/data/world.config"
import { SPLITTER_COPY_OFFSETS, blastHits, splitterCopyStats } from "@/data/enemyBehaviour.rules"
import {
  BLAST_RING_POOL_SIZE,
  BLOCK_SPARK_POOL_SIZE,
  BOMBER_BLAST_RADIUS_PX,
  SPLITTER_COPIES,
} from "@/data/enemyTypes.config"
import type { Enemy } from "@/game/entities/Enemy"
import type { EnemyPool } from "@/game/pools/EnemyPool"

// Feature 016 T009 (research R7, R9; FR-006, FR-008, FR-017, FR-019): the bomber blast and the
// splitter's copies. The split queue is typed arrays and the effect images are created once
// (Principle V): nothing here allocates per frame.

/** The queue holds this many pending splits; further ones are dropped. */
const SPLIT_QUEUE_CAPACITY = 256
const RING_TEXTURE = "enemy_blast_ring"
const SPARK_TEXTURE = "enemy_block_spark"
const RING_LIFE_MS = 300
const SPARK_LIFE_MS = 160
const RING_DEPTH = 9
const SPARK_DEPTH = 9
const SPARK_RADIUS_PX = 8

/** A point the abilities read: the hero (the player's sprite fits). */
export interface HeroPoint {
  readonly x: number
  readonly y: number
}

/**
 * A fixed set of images that each play one short grow-and-fade. Created once; `play` takes a free
 * image (or skips when all are busy) and `update` ages the busy ones.
 */
class FlashPool {
  private readonly images: Phaser.GameObjects.Image[]
  private readonly ageMs: Float32Array
  private readonly busy: Uint8Array
  private readonly lifeMs: number
  private readonly startScale: number
  private readonly endScale: number

  constructor(
    scene: Phaser.Scene,
    textureKey: string,
    size: number,
    lifeMs: number,
    depth: number,
    startScale: number,
    endScale: number
  ) {
    this.lifeMs = lifeMs
    this.startScale = startScale
    this.endScale = endScale
    this.ageMs = new Float32Array(size)
    this.busy = new Uint8Array(size)
    this.images = new Array<Phaser.GameObjects.Image>(size)
    for (let index = 0; index < size; index++) {
      const image = scene.add.image(0, 0, textureKey)
      image.setDepth(depth)
      image.setActive(false)
      image.setVisible(false)
      this.images[index] = image
    }
  }

  play(x: number, y: number): void {
    for (let index = 0; index < this.images.length; index++) {
      if (this.busy[index] === 1) continue
      this.busy[index] = 1
      this.ageMs[index] = 0
      const image = this.images[index]
      image.setPosition(x, y)
      image.setScale(this.startScale)
      image.setAlpha(1)
      image.setActive(true)
      image.setVisible(true)
      return
    }
  }

  update(deltaMs: number): void {
    for (let index = 0; index < this.images.length; index++) {
      if (this.busy[index] === 0) continue
      this.ageMs[index] += deltaMs
      const image = this.images[index]
      if (this.ageMs[index] >= this.lifeMs) {
        this.busy[index] = 0
        image.setActive(false)
        image.setVisible(false)
        continue
      }
      const progress = this.ageMs[index] / this.lifeMs
      image.setScale(this.startScale + (this.endScale - this.startScale) * progress)
      image.setAlpha(1 - progress)
    }
  }
}

const ensureRingTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(RING_TEXTURE)) return
  const size = BOMBER_BLAST_RADIUS_PX * 2 + 4
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.lineStyle(4, 0xff8a3c, 1)
  graphics.strokeCircle(size / 2, size / 2, BOMBER_BLAST_RADIUS_PX)
  graphics.generateTexture(RING_TEXTURE, size, size)
  graphics.destroy()
}

const ensureSparkTexture = (scene: Phaser.Scene): void => {
  if (scene.textures.exists(SPARK_TEXTURE)) return
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false)
  graphics.fillStyle(0xeaf6ff, 1)
  graphics.fillCircle(SPARK_RADIUS_PX, SPARK_RADIUS_PX, SPARK_RADIUS_PX)
  graphics.generateTexture(SPARK_TEXTURE, SPARK_RADIUS_PX * 2, SPARK_RADIUS_PX * 2)
  graphics.destroy()
}

export class EnemyAbilitySystem {
  private readonly enemies: Pick<EnemyPool, "acquire" | "vanish">
  private readonly hero: HeroPoint
  private readonly onHeroBlast: (damage: number) => void
  private readonly rings: FlashPool
  private readonly sparks: FlashPool
  // Split queue: typed arrays, `queued` entries are valid.
  private readonly queueX = new Float32Array(SPLIT_QUEUE_CAPACITY)
  private readonly queueY = new Float32Array(SPLIT_QUEUE_CAPACITY)
  private readonly queueMaxHp = new Float32Array(SPLIT_QUEUE_CAPACITY)
  private readonly queueXp = new Int32Array(SPLIT_QUEUE_CAPACITY)
  private readonly queueGold = new Int32Array(SPLIT_QUEUE_CAPACITY)
  private queued = 0

  /**
   * `hero` is read live (the player's sprite). `onHeroBlast(damage)` passes the damage before
   * Defense (the scene applies it); the scene decides about invulnerability and the victory
   * collector.
   */
  constructor(
    scene: Phaser.Scene,
    enemies: Pick<EnemyPool, "acquire" | "vanish">,
    hero: HeroPoint,
    onHeroBlast: (damage: number) => void
  ) {
    this.enemies = enemies
    this.hero = hero
    this.onHeroBlast = onHeroBlast
    ensureRingTexture(scene)
    ensureSparkTexture(scene)
    this.rings = new FlashPool(
      scene,
      RING_TEXTURE,
      BLAST_RING_POOL_SIZE,
      RING_LIFE_MS,
      RING_DEPTH,
      0.2,
      1
    )
    this.sparks = new FlashPool(
      scene,
      SPARK_TEXTURE,
      BLOCK_SPARK_POOL_SIZE,
      SPARK_LIFE_MS,
      SPARK_DEPTH,
      1,
      0.3
    )
  }

  /**
   * A bomber's flash ended: hurt the hero if inside the blast, show the ring and remove the
   * bomber. It is not a kill: no XP, gold or drop.
   */
  onBlast(bomber: Enemy): void {
    const x = bomber.sprite.x
    const y = bomber.sprite.y
    if (blastHits(this.hero.x - x, this.hero.y - y)) this.onHeroBlast(bomber.damage)
    this.rings.play(x, y)
    this.enemies.vanish(bomber)
  }

  /** A spark where a shield stopped a projectile. */
  playBlockSpark(x: number, y: number): void {
    this.sparks.play(x, y)
  }

  /**
   * Queues the split of a killed splitter. The copies appear on the next `update`, so the hit
   * that killed the parent never reaches them. A full queue drops the split.
   */
  queueSplit(x: number, y: number, maxHp: number, xpValue: number, goldValue: number): void {
    if (this.queued >= SPLIT_QUEUE_CAPACITY) return
    const slot = this.queued
    this.queueX[slot] = x
    this.queueY[slot] = y
    this.queueMaxHp[slot] = maxHp
    this.queueXp[slot] = xpValue
    this.queueGold[slot] = goldValue
    this.queued++
  }

  /** Empties the split queue (a boss start). */
  clear(): void {
    this.queued = 0
  }

  /** Spawns the queued copies (as many as free slots allow) and ages the effects. */
  update(deltaMs: number, stageTimeMs: number, stageNumber: number): void {
    if (this.queued > 0) {
      const copyStats = scaleEnemyStats("splitterCopy", stageTimeMs, stageNumber)
      for (let slot = 0; slot < this.queued; slot++) {
        for (let index = 0; index < SPLITTER_COPIES; index++) {
          const copy = this.enemies.acquire()
          if (copy === null) continue
          const stats = splitterCopyStats(
            this.queueMaxHp[slot],
            this.queueXp[slot],
            this.queueGold[slot],
            copyStats,
            index
          )
          copy.spawn({
            archetypeId: "splitterCopy",
            // Feature 034: a copy of a splitter killed at the border still starts inside the map.
            x: clampToSpawnArea(
              this.queueX[slot] + SPLITTER_COPY_OFFSETS[index].x,
              WORLD_MIN_PX + SPAWN_WORLD_PAD_PX,
              WORLD_MAX_PX - SPAWN_WORLD_PAD_PX
            ),
            y: clampToSpawnArea(
              this.queueY[slot] + SPLITTER_COPY_OFFSETS[index].y,
              WORLD_MIN_PX + SPAWN_WORLD_PAD_PX,
              WORLD_MAX_PX - SPAWN_WORLD_PAD_PX
            ),
            ...stats,
          })
        }
      }
      this.queued = 0
    }
    this.rings.update(deltaMs)
    this.sparks.update(deltaMs)
  }
}
