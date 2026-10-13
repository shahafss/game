import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { GearDrop } from "@/game/entities/GearDrop"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import type { Item, Rarity } from "@/types/item"
import type { LootCollectedCallback } from "@/types/save"
import {
  CHEST_SPILL_DURATION_MS,
  CHEST_SPILL_MAX_DISTANCE,
  CHEST_SPILL_MIN_DISTANCE,
  LOOT_COLLECT_RADIUS,
  LOOT_MAGNET_SPEED,
  VICTORY_PULL_TARGET_MS,
} from "@/data/loot.config"

const GEAR_DROP_POOL_CAPACITY = 60

/** What the magnet needs to know about the hero; `Player` satisfies it. */
export interface LootMagnetTarget {
  readonly container: { readonly x: number; readonly y: number }
  readonly pickupRadius: number
}

export interface GearDropSystemOptions {
  player: LootMagnetTarget
  /** World bounds; a spilled drop lands inside them. */
  worldMin: number
  worldMax: number
  /** Called when a drop reaches the hero (before the pickup flash); reports the one item. */
  onLootCollected: LootCollectedCallback
}

/** 1% drop chance for regular enemies. */
const DROP_CHANCE_REGULAR = 0.01
/** 5% drop chance for elite enemies. */
const DROP_CHANCE_ELITE = 0.05

const catalogKeys = Object.keys(ITEM_CATALOG)

const rollRandomBaseId = (): string => catalogKeys[Math.floor(Math.random() * catalogKeys.length)]

/**
 * Roll a rarity for an elite drop: 60% uncommon, 40% rare.
 * Regular enemy drops are always common (callers don't need to call this).
 */
const rollEliteRarity = (): Rarity => (Math.random() < 0.6 ? "uncommon" : "rare")

/**
 * GearDropSystem — manages pooled ground-loot gems dropped by enemies.
 *
 * Drop chances:
 *   Regular enemies → 1 % chance → Common item
 *   Elite enemies   → 5 % chance → Uncommon (60 %) or Rare (40 %) item
 *
 * Pickup flow: `update()` pulls every grounded drop within `player.pickupRadius` toward the
 * hero (radius read each frame, so stat changes apply at once). A pulled drop that reaches
 * `LOOT_COLLECT_RADIUS` is marked collected, reported through `onLootCollected` (RunScene records
 * it in the run ledger and emits `run:loot-collected`, which useGameplaySync applies to the
 * persistent state on the Vue side), then plays a short flash and is released.
 *
 * Victory: `startVictoryPull()` pulls everything regardless of radius; `collectAllNow()` is the
 * time-cap fallback.
 *
 * Cleanup: `releaseAll()` is called in RunScene.teardown() to reset every
 * drop (kills tweens, hides sprites, returns instances to the pool).
 */
export class GearDropSystem {
  private readonly pool: ObjectPool<GearDrop>

  private readonly player: LootMagnetTarget
  private readonly worldMin: number
  private readonly worldMax: number
  private readonly onLootCollected: LootCollectedCallback
  /** Set by startVictoryPull(): every grounded drop (also one that lands later) is pulled. */
  private victoryPullActive = false

  constructor(scene: Phaser.Scene, options: GearDropSystemOptions) {
    this.player = options.player
    this.worldMin = options.worldMin
    this.worldMax = options.worldMax
    this.onLootCollected = options.onLootCollected
    this.pool = new ObjectPool<GearDrop>(
      () => new GearDrop(scene),
      GEAR_DROP_POOL_CAPACITY,
      "GearDropPool"
    )
  }

  /**
   * Per-frame update, allocation-free. Grounded drops inside the pickup radius start homing;
   * pulled drops move toward the hero and are collected on arrival. Spilling drops are skipped.
   */
  update(deltaMs: number): void {
    const deltaSeconds = deltaMs / 1000
    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const pickupRadius = this.player.pickupRadius
    const pickupRadiusSq = pickupRadius * pickupRadius
    const collectRadiusSq = LOOT_COLLECT_RADIUS * LOOT_COLLECT_RADIUS

    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive) continue
      if (drop.state === "spilling" || drop.state === "collected") continue

      const dx = heroX - drop.sprite.x
      const dy = heroY - drop.sprite.y
      const distanceSq = dx * dx + dy * dy

      if (drop.state === "grounded") {
        if (this.victoryPullActive) this.enterVictoryPull(drop, Math.sqrt(distanceSq))
        else if (distanceSq <= pickupRadiusSq) drop.startPull()
        else continue
      }

      if (distanceSq <= collectRadiusSq) {
        this.collectDrop(drop)
        continue
      }

      // Steer directly toward the hero — no allocation, no tween overhead. The step never
      // exceeds the remaining distance, so a fast drop snaps onto the hero instead of
      // overshooting and oscillating around it.
      const distance = Math.sqrt(distanceSq)
      const step = drop.pullSpeed * deltaSeconds
      if (step >= distance) {
        drop.sprite.x = heroX
        drop.sprite.y = heroY
        this.collectDrop(drop)
        continue
      }
      const stepOverDistance = step / distance
      drop.sprite.x += dx * stepOverDistance
      drop.sprite.y += dy * stepOverDistance
    }
  }

  /**
   * Roll drop chance and spawn a gem if successful. Called by RunScene
   * inside `onEnemyKilled()` with the enemy's world position and elite flag.
   */
  tryDropFromEnemy(x: number, y: number, isElite: boolean): void {
    const chance = isElite ? DROP_CHANCE_ELITE : DROP_CHANCE_REGULAR
    if (Math.random() >= chance) return

    const rarity: Rarity = isElite ? rollEliteRarity() : "common"
    const item = createItem({ baseId: rollRandomBaseId(), rarity })
    this.spawnDrop(x, y, item)
  }

  /**
   * Allocation-free iterator over uncollected drops on the ground. Used by
   * RunScene's heartbeat serializer to avoid per-drop result objects every 7 s.
   */
  forEachAliveDrop(cb: (item: Item, x: number, y: number) => void): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.item === null) continue
      // A spilling drop is saved where it will land.
      if (drop.state === "spilling") cb(drop.item, drop.landingX, drop.landingY)
      else cb(drop.item, drop.sprite.x, drop.sprite.y)
    }
  }

  countAlive(): number {
    let n = 0
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (drop.alive && !drop.isCollected) n++
    }
    return n
  }

  /**
   * Victory collect: pulls every drop to the hero regardless of radius, at
   * `max(LOOT_MAGNET_SPEED, distance / VICTORY_PULL_TARGET_MS)` so far drops still arrive in time.
   * Drops that are still spilling (or spawn later) join when they land.
   */
  startVictoryPull(): void {
    this.victoryPullActive = true
    const heroX = this.player.container.x
    const heroY = this.player.container.y
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive) continue
      if (drop.state !== "grounded" && drop.state !== "pulled") continue
      this.enterVictoryPull(drop, Math.hypot(heroX - drop.sprite.x, heroY - drop.sprite.y))
    }
  }

  /**
   * Victory cap: releases every remaining drop at once (spilling ones included) and reports all
   * their items in one `onLootCollected` call, after the pool no longer holds them.
   */
  collectAllNow(): void {
    const remaining: Item[] = []
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.item === null) continue
      remaining.push(drop.item)
      this.pool.release(drop)
    }
    if (remaining.length === 0) return
    this.onLootCollected({ items: remaining, gold: 0, diamonds: 0 })
  }

  /** Reconstructs a saved drop directly without re-rolling drop chance. */
  spawnDropFromSave(x: number, y: number, item: Item): void {
    this.spawnDrop(x, y, item)
  }

  /** Spawns a drop exactly at (x, y) with no random scatter. Dev hook and tests. */
  spawnDropAt(x: number, y: number, item: Item): void {
    const drop = this.pool.acquire()
    if (!drop) return
    drop.spawn(x, y, item)
  }

  /**
   * Spawns a chest item that flies from (x, y) to a random point `CHEST_SPILL_MIN_DISTANCE`..
   * `CHEST_SPILL_MAX_DISTANCE` away, clamped to the world. Returns false (spawning nothing)
   * when the drop pool is full.
   */
  spawnSpilled(x: number, y: number, item: Item): boolean {
    const drop = this.pool.acquire()
    if (!drop) return false
    const angle = Math.random() * Math.PI * 2
    const distance =
      CHEST_SPILL_MIN_DISTANCE +
      Math.random() * (CHEST_SPILL_MAX_DISTANCE - CHEST_SPILL_MIN_DISTANCE)
    const landingX = Math.min(this.worldMax, Math.max(this.worldMin, x + Math.cos(angle) * distance))
    const landingY = Math.min(this.worldMax, Math.max(this.worldMin, y + Math.sin(angle) * distance))
    drop.spawn(x, y, item)
    drop.startSpill(x, y, landingX, landingY, CHEST_SPILL_DURATION_MS)
    return true
  }

  /** Release all active drops (kills tweens, hides sprites). Called on teardown. */
  releaseAll(): void {
    this.pool.releaseAll()
  }

  // ─── Private ─────────────────────────────────────────────────────────────

  private enterVictoryPull(drop: GearDrop, distance: number): void {
    const requiredSpeed = (distance / VICTORY_PULL_TARGET_MS) * 1000
    drop.startVictoryPull(Math.max(LOOT_MAGNET_SPEED, requiredSpeed))
  }

  /** Marks the drop collected, reports its item, then plays the flash and releases it. */
  private collectDrop(drop: GearDrop): void {
    const item = drop.item
    if (drop.isCollected || item === null) return
    // Collected before the report: the report snapshots the pools, which must not hold this drop.
    drop.state = "collected"
    this.onLootCollected({ items: [item], gold: 0, diamonds: 0 })
    drop.collect(() => this.pool.release(drop))
  }

  private spawnDrop(x: number, y: number, item: Item): void {
    const drop = this.pool.acquire()
    if (!drop) return
    // Slight random scatter so stacked drops are distinguishable
    const offsetX = (Math.random() - 0.5) * 24
    const offsetY = (Math.random() - 0.5) * 24
    drop.spawn(x + offsetX, y + offsetY, item)
  }
}
