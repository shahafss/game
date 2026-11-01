import { describe, expect, it } from "vitest"
import * as effectArt from "@/data/effectArt.config"
import { LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import { EFFECTS } from "../../../scripts/effect-art/config.ts"

// Feature 018 T007 (data-model "Tuning values"): the shape of the starting values only. The
// numbers themselves (beam width, halo colour, ...) are judged by eye at the check with the user.

describe("effect art tuning values", () => {
  it("counts the lightning frames the effects build produces", () => {
    const lightning = EFFECTS.find((effect) => effect.key === "lightning")
    expect(lightning).toBeDefined()
    expect(effectArt.BEAM_FRAME_COUNT).toBe(lightning?.frames.length)
    expect(LIGHTNING_FRAMES).toHaveLength(effectArt.BEAM_FRAME_COUNT)
  })

  it("has pools big enough for the overlapping bolts (research R5)", () => {
    expect(effectArt.BEAM_POOL_SIZE).toBeGreaterThanOrEqual(4)
    expect(effectArt.HALO_POOL_SIZE).toBeGreaterThanOrEqual(4)
  })

  it("has positive timing and size values", () => {
    expect(effectArt.BEAM_WIDTH_PX).toBeGreaterThan(0)
    expect(effectArt.BEAM_FPS).toBeGreaterThan(0)
    expect(effectArt.BEAM_MIN_LENGTH_PX).toBeGreaterThan(0)
    expect(effectArt.HALO_RADIUS_PX).toBeGreaterThan(0)
    expect(effectArt.HALO_DURATION_MS).toBeGreaterThan(0)
    expect(effectArt.HALO_CORE_RATIO).toBeGreaterThan(0)
    expect(effectArt.HALO_CORE_RATIO).toBeLessThan(1)
  })

  it("draws the halos under the beams", () => {
    expect(effectArt.HALO_DEPTH).toBeLessThan(effectArt.BEAM_DEPTH)
  })

  it("turns the halo cyan, not the old purple", () => {
    expect(effectArt.HALO_TINT).not.toBe(0xb37bff)
    expect(effectArt.HALO_TINT).toBe(0x6fd6ff)
  })
})
