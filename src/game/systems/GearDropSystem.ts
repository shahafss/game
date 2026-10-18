import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { GearDrop } from "@/game/entities/GearDrop"
import { createItem } from "@/data/itemFactory"
import { createRng, deriveSeed } from "@/data/rng"
import type { Rng } from "@/data/rng"
import { GEAR_DROP_CHANCE_ELITE, GEAR_DROP_CHANCE_REGULAR, rollGearDrop } from "@/data/loot.rules"
import type { Item } from "@/types/item"
import { toItemId } from "@/types/ids"
import type { DevClaimDebugItemRequest, RunClaim } from "@/types/api"
import type { GearDropIdentity, GearDropKind, LootCollectedCallback } from "@/types/save"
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
  /** The run's seed: the k-th drop of a kind is rolled from it and k (research R3). */
  runSeed: string
  /** The run's drop-chance stream: decides only whether a kill drops something. */
  dropChance: Rng
  /** Where the drop counters continue on a resumed run. Omitted: both start at 0. */
  initialDropIndices?: { nextGearDropIndex: number; nextEliteDropIndex: number }
}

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
 * Identity (research R3, R6): every drop stores its kind, index within the kind and wave when it
 * is created. Picking up a `gear` or `elite` drop reports one claim of that identity; a
 * `chestSpill` is visual only (its chest claim already granted it), so it reports no claim and
 * is pulled to the hero as soon as it lands, without waiting for the pickup radius.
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
  private readonly runSeed: string
  private readonly dropChance: Rng
  private nextGearDropIndex: number
  private nextEliteDropIndex: number
  /** Set by startVictoryPull(): every grounded drop (also one that lands later) is pulled. */
  private victoryPullActive = false

  constructor(scene: Phaser.Scene, options: GearDropSystemOptions) {
    this.player = options.player
    this.worldMin = options.worldMin
    this.worldMax = options.worldMax
    this.onLootCollected = options.onLootCollected
    this.runSeed = options.runSeed
    this.dropChance = options.dropChance
    this.nextGearDropIndex = options.initialDropIndices?.nextGearDropIndex ?? 0
    this.nextEliteDropIndex = options.initialDropIndices?.nextEliteDropIndex ?? 0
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
        else if (drop.dropKind === "chestSpill" || distanceSq <= pickupRadiusSq) drop.startPull()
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

  /** The counters of the drops rolled so far; saved in the snapshot so a resume continues them. */
  getDropIndices(): { nextGearDropIndex: number; nextEliteDropIndex: number } {
    return {
      nextGearDropIndex: this.nextGearDropIndex,
      nextEliteDropIndex: this.nextEliteDropIndex,
    }
  }

  /**
   * Roll drop chance and spawn a gem if successful. Called by RunScene
   * inside `onEnemyKilled()` with the enemy's world position and elite flag.
   */
  tryDropFromEnemy(x: number, y: number, isElite: boolean, wave: number): void {
    const chance = isElite ? GEAR_DROP_CHANCE_ELITE : GEAR_DROP_CHANCE_REGULAR
    if (this.dropChance() >= chance) return

    // Regular and elite drops are counted apart; the contents depend only on the seed and index.
    const dropKind = isElite ? "elite" : "gear"
    const dropIndex = isElite ? this.nextEliteDropIndex++ : this.nextGearDropIndex++
    this.spawnDrop(x, y, this.rollDropItem(dropKind, dropIndex), { dropKind, dropIndex, wave })
  }

  /**
   * Allocation-free iterator over uncollected drops on the ground. Used by
   * RunScene's heartbeat serializer to avoid per-drop result objects every 7 s.
   */
  forEachAliveDrop(
    cb: (
      item: Item,
      x: number,
      y: number,
      dropKind: GearDropKind,
      dropIndex: number,
      wave: number
    ) => void
  ): void {
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.item === null) continue
      // A spilling drop is saved where it will land.
      if (drop.state === "spilling") {
        cb(drop.item, drop.landingX, drop.landingY, drop.dropKind, drop.dropIndex, drop.wave)
      } else {
        cb(drop.item, drop.sprite.x, drop.sprite.y, drop.dropKind, drop.dropIndex, drop.wave)
      }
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
    const claims: RunClaim[] = []
    const debugItems: DevClaimDebugItemRequest[] = []
    const all = this.pool.all
    for (let i = 0; i < all.length; i++) {
      const drop = all[i]
      if (!drop.alive || drop.isCollected || drop.item === null) continue
      remaining.push(drop.item)
      const claim = toClaim(drop)
      if (claim !== null) claims.push(claim)
      if (drop.dropKind === "debug") debugItems.push(toDebugItem(drop.item))
      this.pool.release(drop)
    }
    if (remaining.length === 0) return
    this.onLootCollected({
      claims,
      items: remaining,
      gold: 0,
      diamonds: 0,
      ...(debugItems.length > 0 ? { debugItems } : {}),
    })
  }

  /** Reconstructs a saved drop directly without re-rolling drop chance, keeping its identity. */
  spawnDropFromSave(x: number, y: number, item: Item, identity: GearDropIdentity): void {
    this.spawnDrop(x, y, item, identity)
  }

  /**
   * Spawns the next regular `gear` drop of the run exactly at (x, y), without the chance roll and
   * with no random scatter: the counter advances and the item is rolled from the seed, so the
   * server's claim grants the same item. Dev hook.
   */
  spawnNextRegularDropAt(x: number, y: number, wave: number): void {
    const dropIndex = this.nextGearDropIndex++
    const drop = this.pool.acquire()
    if (!drop) return
    drop.spawn(x, y, this.rollDropItem("gear", dropIndex), { dropKind: "gear", dropIndex, wave })
  }

  /**
   * Spawns a DEV-only drop with an explicit item exactly at (x, y). It has the `debug` kind: no
   * claim and the regular counter is untouched; picking it up reports the item in `debugItems`.
   */
  spawnDebugItemAt(x: number, y: number, item: Item, wave = 1): void {
    const drop = this.pool.acquire()
    if (!drop) return
    drop.spawn(x, y, item, { dropKind: "debug", dropIndex: 0, wave })
  }

  /**
   * Spawns a chest item that flies from (x, y) to a random point `CHEST_SPILL_MIN_DISTANCE`..
   * `CHEST_SPILL_MAX_DISTANCE` away, clamped to the world. `identity` is the chest's (kind
   * `chestSpill`, the chest's index and wave). Returns false (spawning nothing) when the drop
   * pool is full.
   */
  spawnSpilled(x: number, y: number, item: Item, identity: GearDropIdentity): boolean {
    const drop = this.pool.acquire()
    if (!drop) return false
    const angle = Math.random() * Math.PI * 2 // visual-only random
    const distance =
      CHEST_SPILL_MIN_DISTANCE +
      Math.random() * (CHEST_SPILL_MAX_DISTANCE - CHEST_SPILL_MIN_DISTANCE) // visual-only random
    const landingX = Math.min(
      this.worldMax,
      Math.max(this.worldMin, x + Math.cos(angle) * distance)
    )
    const landingY = Math.min(
      this.worldMax,
      Math.max(this.worldMin, y + Math.sin(angle) * distance)
    )
    drop.spawn(x, y, item, identity)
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
    const claim = toClaim(drop)
    this.onLootCollected({
      claims: claim === null ? [] : [claim],
      items: [item],
      gold: 0,
      diamonds: 0,
      ...(drop.dropKind === "debug" ? { debugItems: [toDebugItem(item)] } : {}),
    })
    drop.collect(() => this.pool.release(drop))
  }

  /** The item of the k-th `gear` or `elite` drop: it depends only on the seed and the index. */
  private rollDropItem(dropKind: "gear" | "elite", dropIndex: number): Item {
    const label = dropKind + ":" + dropIndex
    const { baseId, rarity } = rollGearDrop(
      createRng(deriveSeed(this.runSeed, label)).next,
      dropKind === "elite"
    )
    return createItem({ id: toItemId(nanoid(10)), baseId, rarity })
  }

  private spawnDrop(x: number, y: number, item: Item, identity: GearDropIdentity): void {
    const drop = this.pool.acquire()
    if (!drop) return
    // Slight random scatter so stacked drops are distinguishable
    const offsetX = (Math.random() - 0.5) * 24 // visual-only random
    const offsetY = (Math.random() - 0.5) * 24 // visual-only random
    drop.spawn(x + offsetX, y + offsetY, item, identity)
  }
}

const toDebugItem = (item: Item): DevClaimDebugItemRequest => ({
  baseId: item.baseId,
  rarity: item.rarity,
})

/** The claim for a picked-up drop; a chest spill and a debug drop have none. */
const toClaim = (drop: GearDrop): RunClaim | null =>
  drop.dropKind === "chestSpill" || drop.dropKind === "debug"
    ? null
    : { kind: drop.dropKind, index: drop.dropIndex, wave: drop.wave }
