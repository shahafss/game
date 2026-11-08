import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { XpGem } from "@/game/entities/XpGem"

/**
 * Capacity-bounded pool of XpGem sprites. It builds `initialSize` gems at RunScene.create() and
 * grows in chunks up to the capacity (feature 029), so a short run builds few. Default capacity
 * matches the architecture budget (1 000 gems).
 */
export class XpGemPool {
  readonly pool: ObjectPool<XpGem>

  constructor(scene: Phaser.Scene, capacity = 1_000, initialSize?: number) {
    this.pool = new ObjectPool<XpGem>(() => new XpGem(scene), capacity, "XpGemPool", {
      initialSize,
    })
  }

  acquire(): XpGem | null {
    return this.pool.acquire()
  }

  release(gem: XpGem): void {
    this.pool.release(gem)
  }

  get all(): readonly XpGem[] {
    return this.pool.all
  }

  releaseAll(): void {
    this.pool.releaseAll()
  }
}
