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
  DROP_CLEARANCE_PX,
  OBSTACLE_DEPTH,
  OBSTACLE_MAX_HEIGHT_PX,
  OBSTACLE_MIN_GAP_PX,
  OBSTACLE_MIN_HALF_THICKNESS_PX,
  OBSTACLE_QUERY_MARGIN_PX,
  OBSTACLE_SHADOW_DEPTH,
} from "@/data/stageLooks.config"
import {
  CROWD_RADIUS_PX,
  ELITE_CROWD_RADIUS_MULTIPLIER,
  HERO_BODY_RADIUS,
} from "@/data/crowd.config"
import { ENEMY_TRAITS } from "@/data/enemies.config"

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

  // feature 021: stones and stumps become obstacles (FR-010)
  it("uses the pack's file names (without .png) as meadow frame names", () => {
    const art = LOOKS.sunlitMeadow.art
    if (art === null) throw new Error("The meadow has art")
    const expected = [
      ...Array.from({ length: 10 }, (_, index) => `greenery_${index + 1}`),
      ...Array.from({ length: 3 }, (_, index) => `decor_${index + 5}`),
    ]
    expect(art.props.map((piece) => piece.frame).sort()).toEqual([...expected].sort())
    for (const piece of art.props) {
      expect(piece.frame.startsWith("stones_")).toBe(false)
      expect(piece.frame.startsWith("tree_")).toBe(false)
    }
  })

  // feature 021: stones and stumps become obstacles (FR-010)
  it("gives puddles half the weight of the other pieces", () => {
    const art = LOOKS.sunlitMeadow.art
    if (art === null) throw new Error("The meadow has art")
    for (const piece of art.props) {
      expect(piece.weight).toBe(piece.frame.startsWith("decor_") ? 0.5 : 1)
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

// Feature 021 T002 (FR-001..FR-003, FR-010, FR-013, FR-017; data-model.md "BlockShape",
// "ObstaclePiece", "LookArt", "Constants"): the meadow's obstacle data and the constants around it.

const OBSTACLE_FRAMES = [
  ...Array.from({ length: 6 }, (_, index) => `stones_${index + 2}`),
  "decor_10",
  ...Array.from({ length: 3 }, (_, index) => `tree_${index + 13}`),
]

const meadowArt = () => {
  const art = LOOKS.sunlitMeadow.art
  if (art === null) throw new Error("The meadow has art")
  return art
}

// The regular enemy body radius uses the crowd radius minus 2 and the look scale (CROWD_RADIUS_PX - 2).
const largestLookScale = Math.max(
  ...Object.entries(ENEMY_TRAITS)
    .filter(([archetype]) => archetype !== "boss")
    .map(([, traits]) => traits.look.scale)
)
const maxRegularBodyRadius = (CROWD_RADIUS_PX - 2) * largestLookScale
const eliteBodyRadius = maxRegularBodyRadius * ELITE_CROWD_RADIUS_MULTIPLIER

describe("meadow obstacles (feature 021)", () => {
  it("lists exactly the ten obstacle frames, unique, with positive weights (FR-001)", () => {
    const art = meadowArt()
    const frames = art.obstacles.map((piece) => piece.frame)
    expect([...frames].sort()).toEqual([...OBSTACLE_FRAMES].sort())
    expect(new Set(frames).size).toBe(frames.length)
    for (const piece of art.obstacles) expect(piece.weight).toBeGreaterThan(0)
  })

  it("gives every shape positive halves, a valid corner radius and the minimum thickness (FR-003)", () => {
    expect(OBSTACLE_MIN_HALF_THICKNESS_PX).toBe(10)
    for (const piece of meadowArt().obstacles) {
      const { halfWidth, halfHeight, cornerRadius } = piece.shape
      expect(halfWidth).toBeGreaterThan(0)
      expect(halfHeight).toBeGreaterThan(0)
      expect(cornerRadius).toBeGreaterThan(0)
      expect(cornerRadius).toBeLessThanOrEqual(Math.min(halfWidth, halfHeight))
      expect(Math.min(halfWidth, halfHeight)).toBeGreaterThanOrEqual(OBSTACLE_MIN_HALF_THICKNESS_PX)
    }
  })

  it("asks for obstacles and a clear start area (FR-013, FR-017)", () => {
    const art = meadowArt()
    expect(art.obstacleCount).toBeGreaterThan(0)
    expect(art.startClearRadiusPx).toBeGreaterThan(0)
  })

  it("leaves the four looks without art without art", () => {
    for (const lookId of LOOK_IDS) {
      if (lookId !== "sunlitMeadow") expect(LOOKS[lookId].art).toBeNull()
    }
  })
})

describe("obstacle constants (feature 021)", () => {
  it("has the height and depth constants of the data model", () => {
    expect(OBSTACLE_MAX_HEIGHT_PX).toBe(32)
    expect(OBSTACLE_SHADOW_DEPTH).toBe(-75)
    expect(OBSTACLE_DEPTH).toBe(-70)
  })

  it("orders the depths: props, shadow, obstacle, actors (FR-009)", () => {
    expect(PROP_DEPTH).toBeLessThan(OBSTACLE_SHADOW_DEPTH)
    expect(OBSTACLE_SHADOW_DEPTH).toBeLessThan(OBSTACLE_DEPTH)
    expect(OBSTACLE_DEPTH).toBeLessThan(4)
    expect(EDGE_DEPTH).toBeLessThan(OBSTACLE_SHADOW_DEPTH)
  })

  it("lets the hero stand on every drop", () => {
    expect(DROP_CLEARANCE_PX).toBeGreaterThanOrEqual(HERO_BODY_RADIUS)
  })

  it("keeps the gap wide enough that no enemy wedges between two shapes (FR-016)", () => {
    expect(OBSTACLE_MIN_GAP_PX).toBeGreaterThanOrEqual(2 * maxRegularBodyRadius + 8)
    expect(OBSTACLE_MIN_GAP_PX).toBeGreaterThan(2 * eliteBodyRadius)
  })

  it("queries far enough for the largest collider", () => {
    expect(OBSTACLE_QUERY_MARGIN_PX).toBeGreaterThanOrEqual(
      Math.max(HERO_BODY_RADIUS, DROP_CLEARANCE_PX, eliteBodyRadius)
    )
  })
})
