import { describe, expect, it } from "vitest"
import { stageArtInlineLimit } from "../../../scripts/stage-art/inlineLimit.ts"

// Feature 020 (T007; FR-018; research R10): Vite never inlines the stage art into the main bundle,
// so a player downloads a look only when its stage starts. Every other file keeps Vite's default
// 4 KB rule (undefined).

describe("stageArtInlineLimit", () => {
  it("returns false for files under src/assets/stages/", () => {
    expect(
      stageArtInlineLimit("/Users/x/survivor-game/src/assets/stages/sunlitMeadow/props-atlas.json")
    ).toBe(false)
    expect(
      stageArtInlineLimit("/Users/x/survivor-game/src/assets/stages/sunlitMeadow/edge.webp")
    ).toBe(false)
  })

  it("returns false for the lobby item icons under src/assets/items/icons/ (feature 025)", () => {
    expect(stageArtInlineLimit("/Users/x/survivor-game/src/assets/items/icons/dex_ring.webp")).toBe(
      false
    )
    expect(
      stageArtInlineLimit("C:\\x\\survivor-game\\src\\assets\\items\\icons\\fallback.webp")
    ).toBe(false)
    // The loot atlas and the weapon files outside the folder keep the default rule
    expect(
      stageArtInlineLimit("/Users/x/survivor-game/src/assets/items/dex_sword.png")
    ).toBeUndefined()
  })

  it("returns undefined for other files, so Vite's default rule applies", () => {
    expect(
      stageArtInlineLimit("/Users/x/survivor-game/src/assets/effects/effects-atlas.json")
    ).toBeUndefined()
    expect(stageArtInlineLimit("/Users/x/survivor-game/src/assets/vite.svg")).toBeUndefined()
  })
})
