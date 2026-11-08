import { POOL_GROWTH_CHUNK } from "@/data/crowd.config"

/**
 * Generic capacity-bounded object pool. By default it builds all instances up front so the hot
 * path (acquire/release) never triggers GC. With `initialSize` below the capacity it builds only
 * that many and grows in chunks when no item is free, up to the capacity (feature 029, research
 * R2). Entities that must play nicely with this pool expose an `alive` flag owned by themselves
 * and a `reset()` hook invoked on release.
 *
 * This is the foundation behind EnemyPool / ProjectilePool.
 */
export interface Poolable {
  alive: boolean
  reset(): void
}

/** A pool with more than this share of its capacity alive trips a one-shot dev warning. */
const POOL_WARN_SHARE = 0.9

/** Feature 029: how many items a pool builds at the start and how many it adds when it grows. */
export interface ObjectPoolOptions {
  /** Items built at construction; defaults to the capacity (full prewarm). */
  initialSize?: number
  /** Items added when no item is free and the pool is below its capacity. */
  growthChunk?: number
}

export class ObjectPool<T extends Poolable> {
  private readonly items: T[] = []
  private readonly factory: (index: number) => T
  private readonly maxItems: number
  private readonly growthChunk: number
  private readonly label: string
  private readonly warnThreshold: number
  private warnedOversize = false

  constructor(
    factory: (index: number) => T,
    capacity: number,
    label = "ObjectPool",
    options: ObjectPoolOptions = {}
  ) {
    this.factory = factory
    this.maxItems = capacity
    this.growthChunk = Math.max(1, options.growthChunk ?? POOL_GROWTH_CHUNK)
    this.label = label
    this.warnThreshold = Math.floor(capacity * POOL_WARN_SHARE)
    const initialSize = options.initialSize ?? capacity
    this.build(Math.min(capacity, Math.max(1, initialSize)))
  }

  /** The most items the pool may ever hold. */
  get capacity(): number {
    return this.maxItems
  }

  /** Builds `count` more items through the factory, dead and reset, at the end of the array. */
  private build(count: number): void {
    for (let n = 0; n < count; n++) {
      const instance = this.factory(this.items.length)
      instance.alive = false
      instance.reset()
      this.items.push(instance)
    }
  }

  private markAlive(item: T): T {
    item.alive = true
    // Dev-only warning: a pool that climbs past 90% of its own capacity
    // almost always indicates a release/leak bug or a tuning error
    // that will tank mobile performance.
    if (!this.warnedOversize && import.meta.env.DEV && this.countAlive() > this.warnThreshold) {
      this.warnedOversize = true
      console.warn(
        `[perf] ${this.label} active count exceeded ${this.warnThreshold} of ${this.maxItems}; investigate release/leak.`
      )
    }
    return item
  }

  /**
   * Returns the first dead instance. With none free and room under the capacity it builds one
   * chunk and returns the first new item; null only when the pool is at its capacity.
   */
  acquire(): T | null {
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i]
      if (!item.alive) return this.markAlive(item)
    }
    const size = this.items.length
    if (size >= this.maxItems) return null
    this.build(Math.max(1, Math.min(this.growthChunk, this.maxItems - size)))
    return this.markAlive(this.items[size])
  }

  release(item: T): void {
    if (!item.alive) return
    item.alive = false
    item.reset()
  }

  /**
   * Raw access to the backing array. Callers MUST respect the `alive`
   * flag when iterating so dead instances are skipped. No allocations.
   */
  get all(): readonly T[] {
    return this.items
  }

  countAlive(): number {
    let n = 0
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].alive) n++
    }
    return n
  }

  releaseAll(): void {
    for (let i = 0; i < this.items.length; i++) {
      if (!this.items[i].alive) continue
      try {
        this.release(this.items[i])
      } catch (err) {
        // A partially-destroyed entity (e.g. physics body already torn down
        // by Phaser's world shutdown) must not abort cleanup for the rest.
        console.warn("ObjectPool.releaseAll: reset() threw, skipping item", err)
      }
    }
  }
}
