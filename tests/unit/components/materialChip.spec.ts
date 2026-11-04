import { describe, expect, it } from "vitest"
import { materialChipLinesOf } from "@/components/game/materialChip"
import { MATERIALS } from "@/data/materials.config"
import { rarityPalette, stoneChipColor } from "@/styles/tokens"

describe("materialChipLinesOf (feature 025 T028)", () => {
  it("lists scrolls in rank order, then the stones, with their counts", () => {
    const lines = materialChipLinesOf({
      purity_stone: 3,
      enhancement_stone: 2,
      scroll_highest: 1,
      scroll_low: 4,
    })
    expect(lines.map((line) => [line.id, line.count])).toEqual([
      ["scroll_low", 4],
      ["scroll_highest", 1],
      ["enhancement_stone", 2],
      ["purity_stone", 3],
    ])
  })

  it("takes the stone labels from MATERIALS and the colours from the tokens", () => {
    const [enhancement, purity] = materialChipLinesOf({ enhancement_stone: 1, purity_stone: 1 })
    expect(enhancement.label).toBe(MATERIALS.find((m) => m.id === "enhancement_stone")?.name)
    expect(purity.label).toBe(MATERIALS.find((m) => m.id === "purity_stone")?.name)
    expect(enhancement.color).toBe(stoneChipColor.enhancement_stone)
    expect(purity.color).toBe(stoneChipColor.purity_stone)
  })

  it("names a scroll by its rank and colours it by the rank's rarity", () => {
    const [low, highest] = materialChipLinesOf({ scroll_low: 1, scroll_highest: 1 })
    expect(low.label).toBe("Low scroll")
    expect(low.color).toBe(rarityPalette.common.fg)
    expect(highest.label).toBe("Highest scroll")
    expect(highest.color).toBe(rarityPalette.legendary.fg)
  })

  it("leaves out zero counts", () => {
    expect(materialChipLinesOf({ scroll_low: 0 })).toEqual([])
  })
})
