import { describe, expect, it } from "vitest"
import { GEM_TIER_BLUE_MIN, GEM_TIER_GOLD_MIN, gemTier } from "@/data/xpGems.rules"
import { ENEMY_ARCHETYPE_STATS } from "@/data/enemies.config"
import type { EnemyArchetype } from "@/data/enemies.config"

// Feature 015 T006 (research R11; FR-033): the gem colour from its XP value.
describe("gemTier", () => {
  it("is green below 3, blue from 3 to 4 and gold from 5", () => {
    expect(GEM_TIER_BLUE_MIN).toBe(3)
    expect(GEM_TIER_GOLD_MIN).toBe(5)
    expect(gemTier(1)).toBe("green")
    expect(gemTier(2)).toBe("green")
    expect(gemTier(3)).toBe("blue")
    expect(gemTier(4)).toBe("blue")
    expect(gemTier(5)).toBe("gold")
    expect(gemTier(25)).toBe("gold")
  })

  it("maps the default archetype XP values to their colours", () => {
    // feature 016: the caster is replaced by the Shaman; the new types follow their XP values
    const expected: Record<EnemyArchetype, string> = {
      grunt: "green",
      runner: "green",
      brute: "blue",
      swarmer: "green",
      shaman: "blue",
      bomber: "blue",
      shieldbearer: "gold",
      splitter: "gold",
      splitterCopy: "green",
      elite: "gold",
      boss: "gold",
    }
    for (const archetype of Object.keys(expected) as EnemyArchetype[]) {
      expect(gemTier(ENEMY_ARCHETYPE_STATS[archetype].xpValue), archetype).toBe(expected[archetype])
    }
  })
})
