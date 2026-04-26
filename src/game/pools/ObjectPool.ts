/**
 * Generic fixed-capacity object pool. Pre-allocates all instances on
 * warm-up so the hot path (acquire/release) never triggers GC. Entities
 * that must play nicely with this pool expose an `alive` flag owned by
 * themselves and a `reset()` hook invoked on release.
 *
 * This is the foundation behind EnemyPool / ProjectilePool.
 */
export interface Poolable {
  alive: boolean;
  reset(): void;
}

export class ObjectPool<T extends Poolable> {
  private readonly items: T[] = [];

  constructor(
    factory: (index: number) => T,
    capacity: number,
  ) {
    this.items.length = capacity;
    for (let i = 0; i < capacity; i++) {
      const instance = factory(i);
      instance.alive = false;
      instance.reset();
      this.items[i] = instance;
    }
  }

  /** Returns the first dead instance, or null if the pool is saturated. */
  acquire(): T | null {
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (!item.alive) {
        item.alive = true;
        return item;
      }
    }
    return null;
  }

  release(item: T): void {
    if (!item.alive) return;
    item.alive = false;
    item.reset();
  }

  /**
   * Raw access to the backing array. Callers MUST respect the `alive`
   * flag when iterating so dead instances are skipped. No allocations.
   */
  get all(): readonly T[] {
    return this.items;
  }

  countAlive(): number {
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].alive) n++;
    }
    return n;
  }

  releaseAll(): void {
    for (let i = 0; i < this.items.length; i++) {
      if (!this.items[i].alive) continue;
      try {
        this.release(this.items[i]);
      } catch (err) {
        // A partially-destroyed entity (e.g. physics body already torn down
        // by Phaser's world shutdown) must not abort cleanup for the rest.
        console.warn("ObjectPool.releaseAll: reset() threw, skipping item", err);
      }
    }
  }
}
