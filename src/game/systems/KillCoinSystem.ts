import type * as Phaser from "phaser"
import { KillCoinPool } from "@/game/pools/KillCoinPool"
import {
  KILL_COIN_COLLECT_RADIUS,
  KILL_COIN_HOMING_SPEED,
  KILL_COIN_POOL_CAP,
  KILL_COIN_POOL_INITIAL,
  KILL_COIN_REST_MS,
} from "@/data/killCoins.rules"
import { resolveDropPoint } from "@/data/obstacleCollision.rules"
import type { ObstacleField } from "@/data/obstacleCollision.rules"

const COLLECT_RADIUS_SQ = KILL_COIN_COLLECT_RADIUS * KILL_COIN_COLLECT_RADIUS

/** What the coins fly to: the hero's container (RunScene passes the Player). */
export interface KillCoinHero {
  readonly container: { readonly x: number; readonly y: number }
}

/**
 * KillCoinSystem: kill gold piles on the ground (feature 037 Revision 2, research R13; FR-022,
 * FR-023, FR-025). Modelled on XpSystem with its own pool, apart from the 60 ground drops:
 *   - `spawn` lands a pile (out of any rock); it rests `KILL_COIN_REST_MS` of update time, then flies
 *     to the hero from any distance (no pickup radius) and calls `onCollect(amount)` on arrival.
 *   - A full pool calls `onCollect(amount)` at once (no pickup line).
 *   - Victory: `startVictoryPull` ends every rest (and later piles skip it); `creditAllNow` counts
 *     every alive pile in one call. Death and surrender: `releaseAll` drops them uncounted.
 * `update` is one allocation-free loop over the pool; time comes only from `update`, so a paused
 * scene holds every pile where it is.
 */
export class KillCoinSystem {
  private readonly coins: KillCoinPool
  private readonly hero: KillCoinHero
  private readonly onCollect: (amount: number) => void
  /** Set by `startVictoryPull`: piles spawned from then on fly at once. */
  private victoryPull = false
  // Feature 021 (FR-014): the stage's obstacle field; null = piles land where they are asked to.
  private obstacles: ObstacleField | null = null
  // Scratch output of resolveDropPoint: no allocation per pile.
  private readonly dropPoint = { x: 0, y: 0 }

  constructor(
    scene: Phaser.Scene,
    hero: KillCoinHero,
    onCollect: (amount: number) => void,
    capacity = KILL_COIN_POOL_CAP,
    initialSize = KILL_COIN_POOL_INITIAL
  ) {
    this.coins = new KillCoinPool(scene, capacity, initialSize)
    this.hero = hero
    this.onCollect = onCollect
  }

  /** Drops a pile of `amount` gold at (x, y). A full pool counts the gold at once (FR-023). */
  spawn(x: number, y: number, amount: number): void {
    if (amount <= 0) return
    const coin = this.coins.acquire()
    if (!coin) {
      this.onCollect(amount)
      return
    }
    const point = this.dropPoint
    point.x = x
    point.y = y
    if (this.obstacles !== null) resolveDropPoint(this.obstacles, x, y, point)
    coin.spawn(point.x, point.y, amount, this.victoryPull ? 0 : KILL_COIN_REST_MS)
  }

  /** Takes the stage's obstacle field (RunScene; null for looks without obstacles). */
  setObstacles(field: ObstacleField | null): void {
    this.obstacles = field
  }

  /**
   * Moves every alive pile out of the active obstacles (an arena that gives its obstacles back).
   * Flying piles are not checked in `update`; they fly over rocks.
   */
  resolveObstacles(): void {
    const field = this.obstacles
    if (field === null) return
    const all = this.coins.all
    const point = this.dropPoint
    for (let i = 0; i < all.length; i++) {
      const coin = all[i]
      if (!coin.alive) continue
      if (resolveDropPoint(field, coin.sprite.x, coin.sprite.y, point)) {
        coin.sprite.setPosition(point.x, point.y)
      }
    }
  }

  /** Per-frame update: rests count down, then piles fly to the hero and are collected on arrival. */
  update(deltaMs: number): void {
    const step = (KILL_COIN_HOMING_SPEED * deltaMs) / 1000
    const heroX = this.hero.container.x
    const heroY = this.hero.container.y
    const all = this.coins.all
    for (let i = 0; i < all.length; i++) {
      const coin = all[i]
      if (!coin.alive) continue

      // The frame that ends the rest only starts the flight: the pile moves from the next frame on.
      if (coin.state === "resting") {
        coin.restMs -= deltaMs
        if (coin.restMs > 0) continue
        coin.restMs = 0
        coin.state = "homing"
        continue
      }

      const dx = heroX - coin.sprite.x
      const dy = heroY - coin.sprite.y
      const distSq = dx * dx + dy * dy
      // Arrived: inside the collect radius, or this frame's step reaches the hero.
      if (distSq <= COLLECT_RADIUS_SQ || step * step >= distSq) {
        const amount = coin.amount
        this.coins.release(coin)
        this.onCollect(amount)
        continue
      }
      const scale = step / Math.sqrt(distSq)
      coin.sprite.x += dx * scale
      coin.sprite.y += dy * scale
    }
  }

  /** Victory (FR-025): every pile flies at once, and piles spawned from now on skip the rest. */
  startVictoryPull(): void {
    this.victoryPull = true
    const all = this.coins.all
    for (let i = 0; i < all.length; i++) {
      const coin = all[i]
      if (!coin.alive || coin.state !== "resting") continue
      coin.restMs = 0
      coin.state = "homing"
    }
  }

  /**
   * Victory's end (FR-025): counts the gold of every alive pile in one `onCollect` call and releases
   * them; nothing when no pile is alive.
   */
  creditAllNow(): void {
    let total = 0
    let count = 0
    const all = this.coins.all
    for (let i = 0; i < all.length; i++) {
      const coin = all[i]
      if (!coin.alive) continue
      total += coin.amount
      count++
      this.coins.release(coin)
    }
    if (count > 0) this.onCollect(total)
  }

  /**
   * Feature 043: appends the [x, y] of every coin pile to `out` from index `count` on, stops when `out` is full and
   * returns the new count. Read-only and allocation-free; the heal placement keeps clear of them.
   */
  writePilePoints(out: Float32Array, count: number): number {
    const all = this.coins.all
    let written = count
    for (let i = 0; i < all.length && written * 2 + 1 < out.length; i++) {
      const coin = all[i]
      if (!coin.alive) continue
      out[written * 2] = coin.sprite.x
      out[written * 2 + 1] = coin.sprite.y
      written++
    }
    return written
  }

  countAlive(): number {
    let count = 0
    const all = this.coins.all
    for (let i = 0; i < all.length; i++) {
      if (all[i].alive) count++
    }
    return count
  }

  /** The gold of every alive pile, resting or flying (the heartbeat saves it as collected, FR-026). */
  aliveTotal(): number {
    let total = 0
    const all = this.coins.all
    for (let i = 0; i < all.length; i++) {
      const coin = all[i]
      if (coin.alive) total += coin.amount
    }
    return total
  }

  /** Drops every pile without counting its gold (death, surrender, teardown; FR-024). */
  releaseAll(): void {
    this.coins.releaseAll()
  }
}
