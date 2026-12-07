import { describe, it, expect } from "vitest"
import {
  ENEMY_CAP,
  ENEMY_POOL_CAPACITY,
  GEM_POOL_CAPACITY,
  PROJECTILE_POOL_CAPACITY,
  ENEMY_POOL_INITIAL,
  GEM_POOL_INITIAL,
  PROJECTILE_POOL_INITIAL,
  POOL_GROWTH_CHUNK,
  CORPSE_CAP,
  CORPSE_POOL_INITIAL,
} from "@/data/crowd.config"

// Feature 015 T025 (research R11; FR-028): the pools follow the enemy cap.
describe("pool capacities", () => {
  it("sizes the enemy pool from ENEMY_CAP, the gem pool at twice it and the projectile pool at least 1024", () => {
    expect(ENEMY_POOL_CAPACITY).toBe(ENEMY_CAP)
    expect(GEM_POOL_CAPACITY).toBe(2 * ENEMY_CAP)
    expect(PROJECTILE_POOL_CAPACITY).toBe(Math.max(1_024, ENEMY_CAP))
  })

  it("keeps the cap above 500 (FR-028)", () => {
    expect(ENEMY_CAP).toBeGreaterThan(500)
  })
})

// Feature 029 T004 (research R2): pools start small and grow in chunks up to the unchanged caps.
describe("pool initial sizes (feature 029)", () => {
  it("has the agreed initial sizes and growth chunk", () => {
    expect(ENEMY_POOL_INITIAL).toBe(128)
    expect(GEM_POOL_INITIAL).toBe(256)
    expect(PROJECTILE_POOL_INITIAL).toBe(128)
    expect(POOL_GROWTH_CHUNK).toBe(32)
  })

  it("keeps every initial size between 1 and its capacity, and the chunk at least 1", () => {
    expect(ENEMY_POOL_INITIAL).toBeGreaterThanOrEqual(1)
    expect(ENEMY_POOL_INITIAL).toBeLessThanOrEqual(ENEMY_POOL_CAPACITY)
    expect(GEM_POOL_INITIAL).toBeGreaterThanOrEqual(1)
    expect(GEM_POOL_INITIAL).toBeLessThanOrEqual(GEM_POOL_CAPACITY)
    expect(PROJECTILE_POOL_INITIAL).toBeGreaterThanOrEqual(1)
    expect(PROJECTILE_POOL_INITIAL).toBeLessThanOrEqual(PROJECTILE_POOL_CAPACITY)
    // Feature 034 (research R3): the corpse pool follows the same rule.
    expect(CORPSE_POOL_INITIAL).toBeGreaterThanOrEqual(1)
    expect(CORPSE_POOL_INITIAL).toBeLessThanOrEqual(CORPSE_CAP)
    expect(POOL_GROWTH_CHUNK).toBeGreaterThanOrEqual(1)
  })

  it("keeps the capacities at their current values (no gameplay change, FR-004)", () => {
    expect(ENEMY_POOL_CAPACITY).toBe(3_000)
    expect(GEM_POOL_CAPACITY).toBe(6_000)
    expect(PROJECTILE_POOL_CAPACITY).toBe(3_000)
  })
})
