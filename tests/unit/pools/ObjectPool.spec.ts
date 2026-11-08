import { describe, it, expect, vi, afterEach } from "vitest"
import { ObjectPool } from "@/game/pools/ObjectPool"
import type { Poolable } from "@/game/pools/ObjectPool"
import { POOL_GROWTH_CHUNK } from "@/data/crowd.config"

// Feature 015 T025 (research R11): the dev leak warning is per pool, at 90% of its capacity, so a
// pool sized for 1,500 enemies does not warn at 500.

const makeItem = (): Poolable => ({ alive: false, reset: () => undefined })

afterEach(() => {
  vi.restoreAllMocks()
})

describe("ObjectPool leak warning", () => {
  it("warns once when more than 90% of the pool's capacity is alive", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const pool = new ObjectPool(makeItem, 100, "TestPool")

    for (let taken = 0; taken < 90; taken++) pool.acquire()
    expect(warn).not.toHaveBeenCalled()

    pool.acquire()
    pool.acquire()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain("TestPool")
  })

  it("does not warn at 500 alive in a pool of 1,500", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const pool = new ObjectPool(makeItem, 1_500, "BigPool")

    for (let taken = 0; taken < 600; taken++) pool.acquire()

    expect(warn).not.toHaveBeenCalled()
  })
})

// Feature 029 T005 (research R2; contracts/object-pool.md): a pool can start small and grow.
interface TrackedItem extends Poolable {
  index: number
  resets: number
}

const makeTracked = (index: number): TrackedItem => ({
  index,
  resets: 0,
  alive: true,
  reset() {
    this.resets++
  },
})

describe("ObjectPool growth (feature 029)", () => {
  it("builds the full capacity when no options are given", () => {
    const factory = vi.fn(makeItem)
    const pool = new ObjectPool(factory, 10)

    expect(factory).toHaveBeenCalledTimes(10)
    expect(pool.all).toHaveLength(10)
    expect(pool.capacity).toBe(10)
  })

  it("builds min(capacity, max(1, initialSize)) items", () => {
    expect(new ObjectPool(makeItem, 100, "P", { initialSize: 8 }).all).toHaveLength(8)
    expect(new ObjectPool(makeItem, 5, "P", { initialSize: 50 }).all).toHaveLength(5)
    expect(new ObjectPool(makeItem, 5, "P", { initialSize: 0 }).all).toHaveLength(1)
    expect(new ObjectPool(makeItem, 0, "P", { initialSize: 4 }).all).toHaveLength(0)
    expect(new ObjectPool(makeItem, 0).all).toHaveLength(0)
  })

  it("reports the cap through capacity, not the built size", () => {
    const pool = new ObjectPool(makeItem, 100, "P", { initialSize: 8 })

    expect(pool.capacity).toBe(100)
  })

  it("builds one chunk through the factory when no item is free, and returns the first new one alive", () => {
    const pool = new ObjectPool(makeTracked, 100, "P", { initialSize: 4, growthChunk: 10 })
    for (let taken = 0; taken < 4; taken++) pool.acquire()

    const grown = pool.acquire() as TrackedItem

    expect(pool.all).toHaveLength(14)
    expect(grown.index).toBe(4)
    expect(grown.alive).toBe(true)
    expect(pool.countAlive()).toBe(5)
    // The other new items were set dead and reset like prewarmed ones
    const rest = pool.all.slice(5) as TrackedItem[]
    expect(rest.every((item) => !item.alive && item.resets === 1)).toBe(true)
  })

  it("uses POOL_GROWTH_CHUNK when no growthChunk is given", () => {
    const pool = new ObjectPool(makeItem, 1_000, "P", { initialSize: 1 })
    pool.acquire()

    pool.acquire()

    expect(pool.all).toHaveLength(1 + POOL_GROWTH_CHUNK)
  })

  it("grows by only the room left under the cap, then returns null at the cap", () => {
    const pool = new ObjectPool(makeItem, 10, "P", { initialSize: 4, growthChunk: 8 })
    for (let taken = 0; taken < 4; taken++) pool.acquire()

    expect(pool.acquire()).not.toBeNull()
    expect(pool.all).toHaveLength(10)
    for (let taken = 0; taken < 5; taken++) expect(pool.acquire()).not.toBeNull()
    expect(pool.countAlive()).toBe(10)
    expect(pool.acquire()).toBeNull()
    expect(pool.all).toHaveLength(10)
  })

  it("keeps the same all array instance across growth", () => {
    const pool = new ObjectPool(makeItem, 20, "P", { initialSize: 2, growthChunk: 4 })
    const before = pool.all

    for (let taken = 0; taken < 10; taken++) pool.acquire()

    expect(pool.all).toBe(before)
    expect(before.length).toBeGreaterThan(2)
  })

  it("releaseAll and countAlive work across grown items", () => {
    const pool = new ObjectPool(makeItem, 20, "P", { initialSize: 2, growthChunk: 4 })
    for (let taken = 0; taken < 9; taken++) pool.acquire()
    expect(pool.countAlive()).toBe(9)

    pool.releaseAll()

    expect(pool.countAlive()).toBe(0)
  })

  it("measures the leak warning against the capacity and prints it", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const pool = new ObjectPool(makeItem, 100, "GrowPool", { initialSize: 10, growthChunk: 1 })

    for (let taken = 0; taken < 90; taken++) pool.acquire()
    expect(warn).not.toHaveBeenCalled()
    pool.acquire()

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain("of 100")
    expect(warn.mock.calls[0][0]).not.toContain("of 91")
  })
})
