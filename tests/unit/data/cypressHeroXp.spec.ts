import { describe, expect, it } from "vitest"
import { heroXpForRun, xpForLevel } from "@/data/heroes.config"
import {
  HERO_XP_FOR_ONE_MINUTE,
  ONE_MINUTE_MS,
  XP_FOR_LEVEL_2,
  XP_FOR_LEVEL_4,
  XP_FOR_LEVEL_8,
} from "../../../cypress/support/heroXp"

// The E2E specs can't import xpForLevel (Cypress's bundler doesn't resolve the `@/` alias), so
// they use these constants. This keeps them in step with the XP curve.
describe("cypress/support/heroXp", () => {
  it("matches xpForLevel", () => {
    expect(XP_FOR_LEVEL_2).toBe(xpForLevel(2))
    expect(XP_FOR_LEVEL_4).toBe(xpForLevel(4))
    expect(XP_FOR_LEVEL_8).toBe(xpForLevel(8))
  })

  it("matches the hero XP of a surrender at one minute", () => {
    expect(HERO_XP_FOR_ONE_MINUTE).toBe(heroXpForRun(ONE_MINUTE_MS, false))
  })
})
