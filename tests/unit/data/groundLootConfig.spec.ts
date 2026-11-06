import { describe, it, expect } from "vitest"
import {
  AURA_DISTANCE,
  AURA_QUALITY,
  AURA_SCALE,
  AURA_STRENGTH,
  CHEST_SPILL_REST_MS,
  CLICK_HIT_RADIUS_PX,
  LOOT_CULL_MARGIN_PX,
  LOOT_DISPLAY_PX,
  LOOT_TEXTURE_PX,
  TOOLTIP_OFFSET_PX,
} from "@/data/groundLoot.config"

// Pins the Config table of specs/025-item-art/data-model.md.
// AURA_SCALE (0.75 -> 4) and AURA_STRENGTH (2 -> 4) were tuned by the user's play-test, T025: "aura
// looks good enough" at these hand-set values (T026).
describe("ground loot config (feature 025)", () => {
  it("pins every constant", () => {
    expect(LOOT_DISPLAY_PX).toBe(28)
    expect(LOOT_TEXTURE_PX).toBe(56)
    expect(AURA_DISTANCE).toBe(4)
    expect(AURA_SCALE).toBe(4) // tuned by the user's play-test, T025
    expect(AURA_STRENGTH).toBe(4) // tuned by the user's play-test, T025
    expect(AURA_QUALITY).toBe(6)
    expect(LOOT_CULL_MARGIN_PX).toBe(32)
    expect(CLICK_HIT_RADIUS_PX).toBe(18)
    expect(TOOLTIP_OFFSET_PX).toBe(22)
    expect(CHEST_SPILL_REST_MS).toBe(1000) // feature 025 T031 (play-test)
  })

  // Reason: the 1.5 game px of the first values (0.75 scale) was tuned by the user's play-test, T025:
  // 4 x 4 = 16 texture px = 8 game px at the 28 / 56 display ratio.
  it("gives an aura 8 game px thick at the tuned values", () => {
    expect((AURA_DISTANCE * AURA_SCALE * LOOT_DISPLAY_PX) / LOOT_TEXTURE_PX).toBeCloseTo(8, 10)
  })
})
