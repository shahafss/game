import type * as Phaser from "phaser"
import type { Player } from "@/game/entities/Player"
import { XpGemPool } from "@/game/pools/XpGemPool"
import type { LevelUpDirector } from "@/game/systems/LevelUpDirector"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"

/**
 * Distance at which a gem is collected (px). Kept small so the player
 * visually "touches" the gem before it disappears.
 */
const COLLECT_RADIUS = 18
const COLLECT_RADIUS_SQ = COLLECT_RADIUS * COLLECT_RADIUS

/**
 * Travel speed of a gem homing toward the player (px/s).
 * Fast enough to feel responsive at any map distance.
 */
const MAGNET_SPEED = 320

/**
 * XpSystem — global, automatic gem collection.
 *
 * Design contract (per M6 correction):
 *   - Every XpGem starts homing toward the player the instant it spawns.
 *   - There is NO pickup-radius gate. XP collection is unconditional.
 *   - Gear loot is not handled here: GearDropSystem pulls drops within the hero's pickup radius,
 *     and BossDirector opens chests by proximity.
 *
 * Performance:
 *   - Gems are plain Sprites — zero arcade physics overhead.
 *   - update() is a single O(n) loop over the backing array with no
 *     per-frame allocations: one sqrt + a few multiplications per alive gem.
 *   - 1000 gems flying simultaneously adds ≈0.05 ms per frame on modern
 *     hardware — well within the 16 ms budget.
 */
export class XpSystem {
  private readonly gems: XpGemPool
  private readonly player: Player
  private readonly director: LevelUpDirector
  // Feature 021 (FR-014): the stage's obstacle field; null = drops land where they are asked to.
  private obstacles: ObstacleField | null = null
  // Scratch output of resolveDropPoint: no allocation per drop.
  private readonly dropPoint = { x: 0, y: 0 }

  constructor(
    scene: Phaser.Scene,
    player: Player,
    director: LevelUpDirector,
    capacity = 1_000,
    initialSize?: number
  ) {
    this.gems = new XpGemPool(scene, capacity, initialSize)
    this.player = player
    this.director = director
  }

  /**
   * Drops a gem that flies to the hero. A full pool never loses XP: the gem's value is granted
   * straight away instead (FR-029).
   */
  spawnGem(x: number, y: number, value: number): void {
    const gem = this.gems.acquire()
    if (!gem) {
      this.director.addXp(value)
      return
    }
    const point = this.dropPoint
    point.x = x
    point.y = y
    if (this.obstacles !== null) resolveDropPoint(this.obstacles, x, y, point)
    gem.spawn(point.x, point.y, value)
  }

  /** Takes the stage's obstacle field (RunScene; null for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /**
   * Moves every alive gem out of the active obstacles (an arena that gives its obstacles back).
   * Gems homing on the hero are not checked in `update`; they fly over rocks.
   */
  resolveObstacles(): void {
    const field = this.obstacles
    if (field === null) return
    const all = this.gems.all
    const point = this.dropPoint
    for (let i = 0; i < all.length; i++) {
      const gem = all[i]
      if (!gem.alive) continue
      if (resolveDropPoint(field, gem.sprite.x, gem.sprite.y, point)) {
        gem.sprite.setPosition(point.x, point.y)
      }
    }
  }

  /**
   * Per-frame update. Every alive gem moves toward the player;
   * gems that reach COLLECT_RADIUS are collected immediately.
   */
  update(deltaMs: number): void {
    const dtS = deltaMs / 1000
    const px = this.player.container.x
    const py = this.player.container.y

    const all = this.gems.all
    for (let i = 0; i < all.length; i++) {
      const gem = all[i]
      if (!gem.alive) continue

      const dx = px - gem.sprite.x
      const dy = py - gem.sprite.y
      const distSq = dx * dx + dy * dy

      if (distSq <= COLLECT_RADIUS_SQ) {
        this.director.addXp(gem.value)
        this.gems.release(gem)
        continue
      }

      // Steer directly toward player — no allocation, no tween overhead.
      const invLen = 1 / (Math.sqrt(distSq) + 0.001)
      gem.sprite.x += dx * invLen * MAGNET_SPEED * dtS
      gem.sprite.y += dy * invLen * MAGNET_SPEED * dtS
    }
  }

  /**
   * Allocation-free iterator over alive gems. Used by RunScene's heartbeat
   * serializer so it can route every alive gem through its scratch buffer
   * without spawning per-gem result objects every 7 s.
   */
  forEachAliveGem(cb: (x: number, y: number, value: number) => void): void {
    const all = this.gems.all
    for (let i = 0; i < all.length; i++) {
      const gem = all[i]
      if (!gem.alive) continue
      cb(gem.sprite.x, gem.sprite.y, gem.value)
    }
  }

  countAlive(): number {
    let n = 0
    const all = this.gems.all
    for (let i = 0; i < all.length; i++) {
      if (all[i].alive) n++
    }
    return n
  }

  releaseAll(): void {
    this.gems.releaseAll()
  }
}
