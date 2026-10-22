import { describe, expect, it } from "vitest"
import { formatClassSetLine, formatClassSetTiers } from "@/components/meta/classSetLine"

// Feature 009 T014: the set line and tier chart texts of contracts/class-sets.md "UI rules".

describe("formatClassSetLine", () => {
  it.each([0, 1, 2, 3, 4, 5])("shows only the set name and count for %i pieces", (count) => {
    expect(formatClassSetLine("warrior", count)).toBe(`Plate Set ${count}/5`)
  })

  it("names the theme of each hero", () => {
    expect(formatClassSetLine("archer", 0)).toBe("Leather Set 0/5")
    expect(formatClassSetLine("mage", 0)).toBe("Cloth Set 0/5")
  })

  it("returns undefined for an unknown hero", () => {
    expect(formatClassSetLine("nobody", 3)).toBeUndefined()
  })
})

describe("formatClassSetTiers", () => {
  const texts = ["2 pieces: +10%", "4 pieces: +20%", "5 pieces: +30%"]

  it.each([
    [0, [false, false, false]],
    [1, [false, false, false]],
    [2, [true, false, false]],
    [3, [true, false, false]],
    [4, [false, true, false]],
    [5, [false, false, true]],
  ])("lists the tiers lowest first and marks the reached one for %i pieces", (count, current) => {
    expect(formatClassSetTiers(count)).toEqual(
      texts.map((text, index) => ({ text, current: current[index] }))
    )
  })
})
