import { describe, expect, it } from "vitest"
import { heroLevelFromXp } from "@/data/heroes.config"

// Run-time check (research R1): the server imports run-time VALUES from the shared rules layer
// (@/data/*), not only types. This proves the `@/` alias resolves to the synced copy under
// Vitest. (feature 014: level 2 now needs 110 XP.)
const XP_FOR_LEVEL_TWO = 110
const EXPECTED_LEVEL_TWO = 2

describe("shared rules at run time", () => {
  it("runs heroLevelFromXp from @/data/heroes.config", () => {
    expect(heroLevelFromXp(XP_FOR_LEVEL_TWO)).toBe(EXPECTED_LEVEL_TWO)
  })
})
