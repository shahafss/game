import { describe, it, expect } from "vitest"
import {
  LAYOUT_BASE_SEED,
  LOOKS,
  LOOK_IDS,
  PARTICLE_POOL_MAX,
  POLLEN_ALPHA_MAX,
  POLLEN_ALPHA_MIN,
  POLLEN_VIEW_MARGIN_PX,
  POLLEN_SIZE_PX,
  POLLEN_SPEED_MAX_PX_PER_S,
  POLLEN_SPEED_MIN_PX_PER_S,
  PROP_DEPTH,
  PROP_FIELD_MARGIN_PX,
  PROP_JITTER_SHARE,
  PROP_MAX_HEIGHT_PX,
  EDGE_DEPTH,
  POLLEN_DEPTH,
  VIGNETTE_DEPTH,
} from "@/data/stageLooks.config"

// Feature 020 T004 (FR-012..FR-015; data-model.md "Look", "LookTier", "LookArt"): the five looks and
// the tuning constants of the stage look system. Feature 020: Phase D feedback (2026-11-02) changed the
// start values (half the props, no extra props per tier, a clearer tint shift, stronger vignette and
// pollen) and anchored the pollen in the world.

const channel = (color: number, shift: number): number => (color >> shift) & 0xff

describe("LOOKS", () => {
  it("has exactly the five look ids, each under its own key", () => {
    expect(Object.keys(LOOKS).sort()).toEqual([...LOOK_IDS].sort())
    for (const lookId of LOOK_IDS) expect(LOOKS[lookId].id).toBe(lookId)
  })

  it("gives art to the Sunlit Meadow only (FR-004)", () => {
    expect(LOOKS.sunlitMeadow.art).not.toBeNull()
    for (const lookId of LOOK_IDS) {
      if (lookId !== "sunlitMeadow") expect(LOOKS[lookId].art).toBeNull()
    }
  })

  it.each([...LOOK_IDS])("keeps the tier endpoints of %s gentle (FR-015)", (lookId) => {
    const { first, last } = LOOKS[lookId].tierEnds
    for (const shift of [16, 8, 0]) {
      expect(channel(last.tint, shift)).toBeGreaterThanOrEqual(0.65 * channel(first.tint, shift))
    }
    expect(last.vignetteAlpha).toBeGreaterThanOrEqual(first.vignetteAlpha)
    expect(last.vignetteAlpha - first.vignetteAlpha).toBeLessThanOrEqual(0.25)
  })

  it("lists meadow props with positive weights and unique frames", () => {
    const art = LOOKS.sunlitMeadow.art
    expect(art).not.toBeNull()
    if (art === null) return
    expect(art.props.length).toBeGreaterThan(0)
    for (const piece of art.props) expect(piece.weight).toBeGreaterThan(0)
    const frames = art.props.map((piece) => piece.frame)
    expect(new Set(frames).size).toBe(frames.length)
  })

  it("uses the pack's file names (without .png) as meadow frame names", () => {
    const art = LOOKS.sunlitMeadow.art
    if (art === null) throw new Error("The meadow has art")
    const expected = [
      ...Array.from({ length: 10 }, (_, index) => `greenery_${index + 1}`),
      ...Array.from({ length: 6 }, (_, index) => `stones_${index + 2}`),
      ...Array.from({ length: 3 }, (_, index) => `tree_${index + 13}`),
      ...Array.from({ length: 3 }, (_, index) => `decor_${index + 5}`),
    ]
    expect(art.props.map((piece) => piece.frame).sort()).toEqual([...expected].sort())
  })

  it("gives puddles and stumps half the weight of the other pieces", () => {
    const art = LOOKS.sunlitMeadow.art
    if (art === null) throw new Error("The meadow has art")
    for (const piece of art.props) {
      const isHalfWeight = piece.frame.startsWith("tree_") || piece.frame.startsWith("decor_")
      expect(piece.weight).toBe(isHalfWeight ? 0.5 : 1)
    }
  })

  it("starts the meadow at the data-model values", () => {
    const art = LOOKS.sunlitMeadow.art
    if (art === null) throw new Error("The meadow has art")
    expect(art.groundTint).toBe(0xe2e8d4)
    expect(art.propTint).toBe(0xffffff)
    expect(art.edgeWidthPx).toBe(64)
    // feature 020: Phase D feedback round 2
    expect(art.propCount).toBe(50)
    expect(art.particleCount).toBe(24)
    expect(art.vignetteColor).toBe(0x2a3a10)
    expect(art.pollenColor).toBe(0xfff3b0)
    expect(LOOKS.sunlitMeadow.tierEnds.first).toEqual({
      tint: 0xffffff,
      vignetteAlpha: 0.4,
    })
    expect(LOOKS.sunlitMeadow.tierEnds.last).toEqual({
      tint: 0xd8c4a8,
      vignetteAlpha: 0.55,
    })
  })
})

describe("stage look constants", () => {
  it("has a 32-hex layout base seed", () => {
    expect(LAYOUT_BASE_SEED).toMatch(/^[0-9a-f]{32}$/)
  })

  it("caps a prop at half of the hero's 48 px height (FR-007)", () => {
    expect(PROP_MAX_HEIGHT_PX).toBe(24)
  })

  it("has the layout and depth constants of the contract", () => {
    expect(PROP_JITTER_SHARE).toBe(0.3)
    expect(PROP_FIELD_MARGIN_PX).toBe(64)
    expect(PROP_DEPTH).toBe(-90)
    expect(EDGE_DEPTH).toBe(-80)
    expect(POLLEN_DEPTH).toBe(20)
    expect(VIGNETTE_DEPTH).toBe(21)
    expect(PARTICLE_POOL_MAX).toBe(48)
    expect(POLLEN_VIEW_MARGIN_PX).toBe(32)
  })

  it("keeps the pollen ranges ordered and positive", () => {
    // feature 020: Phase D feedback round 2
    expect(POLLEN_SIZE_PX).toBe(4)
    expect(POLLEN_ALPHA_MIN).toBe(0.2)
    expect(POLLEN_ALPHA_MAX).toBe(0.45)
    expect(POLLEN_SIZE_PX).toBeGreaterThan(0)
    expect(POLLEN_SPEED_MIN_PX_PER_S).toBeGreaterThan(0)
    expect(POLLEN_SPEED_MAX_PX_PER_S).toBeGreaterThanOrEqual(POLLEN_SPEED_MIN_PX_PER_S)
    expect(POLLEN_ALPHA_MIN).toBeGreaterThan(0)
    expect(POLLEN_ALPHA_MAX).toBeLessThanOrEqual(1)
    expect(POLLEN_ALPHA_MAX).toBeGreaterThanOrEqual(POLLEN_ALPHA_MIN)
  })
})
