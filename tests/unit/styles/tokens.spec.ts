import { describe, it, expect } from "vitest"
import { materialPalette, stoneChipColor } from "@/styles/tokens"

describe("materialPalette (feature 025)", () => {
  it("keeps the stone colours of feature 011", () => {
    expect(materialPalette.enhancement_stone.fg).toBe("#7dd3fc")
    expect(materialPalette.purity_stone.fg).toBe("#c4b5fd")
  })

  it("holds fg, bg and glow for both stones", () => {
    for (const stone of [materialPalette.enhancement_stone, materialPalette.purity_stone]) {
      expect(stone.bg).toMatch(/^rgba\(/)
      expect(stone.glow).toMatch(/^rgba\(/)
    }
  })
})

describe("stoneChipColor (feature 025 T028)", () => {
  it("keeps the chip colours of feature 011's run result", () => {
    expect(stoneChipColor.enhancement_stone).toBe("#3d8bff")
    expect(stoneChipColor.purity_stone).toBe("#e8eef7")
  })
})
