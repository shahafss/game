import { describe, it, expect } from "vitest"
import {
  ENEMY_CAP,
  ENEMY_POOL_CAPACITY,
  GEM_POOL_CAPACITY,
  PROJECTILE_POOL_CAPACITY,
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
