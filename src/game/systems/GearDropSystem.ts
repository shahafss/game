import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { GearDrop } from "@/game/entities/GearDrop"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { phaserBridge } from "@/game/PhaserBridge"
import type { Item, Rarity } from "@/types/item"

const GEAR_DROP_POOL_CAPACITY = 60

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
 * Pickup flow: player walks over GearDrop sprite → RunScene fires the
 * player↔gearDropGroup overlap → `collectDrop()` → collect tween →
 * `meta:loot-granted` bridge event → applied to the persistent state by
 * useGameplaySync on the Vue side. Items are persisted immediately, just like chest loot.
 *
 * Cleanup: `releaseAll()` is called in RunScene.teardown() to reset every
 * drop (kills tweens, hides sprites, returns instances to the pool).
 */
export class GearDropSystem {
  readonly group: Phaser.Physics.Arcade.Group
  private readonly pool: ObjectPool<GearDrop>

  private readonly runLoot: { items: Item[]; gold: number; diamonds: number } = {
    items: [],
    gold: 0,
    diamonds: 0,
  }

  constructor(scene: Phaser.Scene) {
    this.group = scene.physics.add.group()
    this.pool = new ObjectPool<GearDrop>(
      () => {
        const drop = new GearDrop(scene)
        this.group.add(drop.sprite)
        return drop
      },
      GEAR_DROP_POOL_CAPACITY,
      "GearDropPool"
    )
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
   * Triggered by RunScene when the player overlaps this system's group.
   * Plays the collect animation, accumulates loot, and emits the bridge
   * event that useGameplaySync applies to the persistent state.
   */
  collectDrop(drop: GearDrop): void {
    if (drop.isCollected || !drop.item) return
    const item = drop.item
    drop.collect(() => {
      // Accumulate for run summary
      this.runLoot.items.push(item)

      // Persist immediately via bridge
      phaserBridge.emit("meta:loot-granted", {
        items: [item],
        gold: 0,
        diamonds: 0,
      })

      this.pool.release(drop)
    })
  }

  /** Items collected from ground drops this run (for end-of-run summary). */
  get totalRunLoot(): Readonly<{ items: Item[]; gold: number; diamonds: number }> {
    return this.runLoot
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
      cb(drop.item, drop.sprite.x, drop.sprite.y)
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

  /** Reconstructs a saved drop directly without re-rolling drop chance. */
  spawnDropFromSave(x: number, y: number, item: Item): void {
    this.spawnDrop(x, y, item)
  }

  /** Release all active drops (kills tweens, hides sprites). Called on teardown. */
  releaseAll(): void {
    this.pool.releaseAll()
  }

  // ─── Private ─────────────────────────────────────────────────────────────

  private spawnDrop(x: number, y: number, item: Item): void {
    const drop = this.pool.acquire()
    if (!drop) return
    // Slight random scatter so stacked drops are distinguishable
    const offsetX = (Math.random() - 0.5) * 24
    const offsetY = (Math.random() - 0.5) * 24
    drop.spawn(x + offsetX, y + offsetY, item)
  }
}
