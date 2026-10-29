import { describe, it, expect, vi, afterEach } from "vitest"
import { ObjectPool } from "@/game/pools/ObjectPool"
import type { Poolable } from "@/game/pools/ObjectPool"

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
