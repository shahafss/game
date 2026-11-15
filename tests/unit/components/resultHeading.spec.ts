import { describe, expect, it } from "vitest"
import { resultHeadingOf, SAVING_BADGE } from "@/components/game/resultHeading"

// Feature 033 T005 (data-model §5): the header follows the server's outcome.
describe("resultHeadingOf", () => {
  it.each([
    ["victory", "★ VICTORY!", "Stage Cleared", "victory"],
    ["death", "☠ RUN ENDED", "Battle Report", "defeat"],
    ["surrender", "🏳 SURRENDERED", "Battle Report", "surrender"],
  ] as const)("maps %s", (outcome, badge, title, tone) => {
    expect(resultHeadingOf(outcome)).toEqual({ badge, title, tone })
  })

  it("exports the neutral saving badge", () => {
    expect(SAVING_BADGE).toBe("⏳ SAVING")
  })
})
