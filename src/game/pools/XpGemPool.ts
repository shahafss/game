import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { XpGem } from "@/game/entities/XpGem"

/**
 * Fixed-capacity pool of XpGem sprites, pre-warmed at RunScene.create()
 * to avoid GC pressure mid-fight. Default capacity matches the architecture
 * budget (1 000 gems).
 */
export class XpGemPool {
  readonly pool: ObjectPool<XpGem>

  constructor(scene: Phaser.Scene, capacity = 1_000) {
    this.pool = new ObjectPool<XpGem>(() => new XpGem(scene), capacity, "XpGemPool")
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
