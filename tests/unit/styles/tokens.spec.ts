import { describe, it, expect } from "vitest"
import { colors, guideBubblePalette, materialPalette, stoneChipColor } from "@/styles/tokens"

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

// Feature 044 T030 (research R24; FR-050): the guide's bubble palette.
const luminanceOf = (hex: string): number => {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}
const contrastOf = (foreground: string, background: string): number => {
  const [lighter, darker] = [luminanceOf(foreground), luminanceOf(background)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

describe("guideBubblePalette (feature 044 T030)", () => {
  it("is built from the parchment, ink, bronze and gold tokens", () => {
    expect(guideBubblePalette).toEqual({
      background: colors.parchment,
      text: colors.inkDeep,
      name: colors.bronze,
      edge: colors.gold,
      mark: colors.bronzeRim,
    })
  })

  it("has an opaque 6-digit hex background", () => {
    expect(guideBubblePalette.background).toMatch(/^#[0-9a-fA-F]{6}$/)
  })

  it("keeps the text and the name at least 4.5:1 on the background", () => {
    expect(contrastOf(guideBubblePalette.text, guideBubblePalette.background)).toBeGreaterThanOrEqual(4.5)
    expect(contrastOf(guideBubblePalette.name, guideBubblePalette.background)).toBeGreaterThanOrEqual(4.5)
  })
})
