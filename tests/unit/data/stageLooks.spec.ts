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
  PARTICLE_TUNING,
  TORCH_DEPTH,
} from "@/data/stageLooks.config"
import {
  CROWD_RADIUS_PX,
  ELITE_CROWD_RADIUS_MULTIPLIER,
  HERO_BODY_RADIUS,
} from "@/data/crowd.config"
import { ENEMY_TRAITS } from "@/data/enemies.config"
import type { LookArt, LookId, ParticleKind } from "@/types/stageLooks"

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

  // feature 022: every look has art (FR-001)
  it("gives art to every look (FR-001)", () => {
    for (const lookId of LOOK_IDS) expect(LOOKS[lookId].art).not.toBeNull()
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
    // feature 022: pollenColor is now particleColor (same value)
    expect(art.particleColor).toBe(0xfff3b0)
    expect(art.particleKind).toBe("pollen")
    expect(art.obstacleShadowColor).toBe(0x1a2008)
    expect(art.edgeTorches).toBeNull()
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

// Feature 022 T005 (FR-005, FR-010, FR-013; data-model.md "ParticleKind", "ParticleTuning",
// "EdgeTorchArt"; research R6): the particle tuning table and the torch depth.

const PARTICLE_KINDS: readonly ParticleKind[] = ["pollen", "leaves", "fireflies", "snow", "dust"]

describe("PARTICLE_TUNING (feature 022)", () => {
  it("has the five kinds", () => {
    expect(Object.keys(PARTICLE_TUNING).sort()).toEqual([...PARTICLE_KINDS].sort())
  })

  it.each(PARTICLE_KINDS)("keeps %s inside the readability ranges (FR-005)", (kind) => {
    const tuning = PARTICLE_TUNING[kind]
    expect(tuning.speedMinPxPerS).toBeGreaterThan(0)
    expect(tuning.speedMaxPxPerS).toBeGreaterThanOrEqual(tuning.speedMinPxPerS)
    expect(tuning.alphaMin).toBeGreaterThan(0)
    expect(tuning.alphaMax).toBeGreaterThanOrEqual(tuning.alphaMin)
    expect(tuning.alphaMax).toBeLessThanOrEqual(0.6)
    expect(tuning.sizePx).toBeGreaterThan(0)
    expect(tuning.sizePx).toBeLessThanOrEqual(6)
    expect(tuning.headingSpreadRad).toBeGreaterThanOrEqual(0)
    expect(tuning.swayAmplitudePx).toBeGreaterThanOrEqual(0)
    if (tuning.swayAmplitudePx > 0) expect(tuning.swayPeriodMs).toBeGreaterThan(0)
    expect(tuning.tiltRad).toBeGreaterThanOrEqual(0)
    expect(tuning.pulsePeriodMs).toBeGreaterThanOrEqual(0)
  })

  it("builds the pollen entry from the POLLEN_* constants (FR-013)", () => {
    expect(PARTICLE_TUNING.pollen).toEqual({
      texture: "dot",
      sizePx: POLLEN_SIZE_PX,
      speedMinPxPerS: POLLEN_SPEED_MIN_PX_PER_S,
      speedMaxPxPerS: POLLEN_SPEED_MAX_PX_PER_S,
      headingRad: Math.PI,
      headingSpreadRad: 2 * Math.PI,
      alphaMin: POLLEN_ALPHA_MIN,
      alphaMax: POLLEN_ALPHA_MAX,
      swayAmplitudePx: 0,
      swayPeriodMs: 0,
      tiltRad: 0,
      pulsePeriodMs: 0,
    })
  })

  // The start values of data-model.md "ParticleTuning start values"
  it("has the start values of the data model", () => {
    expect(PARTICLE_TUNING.leaves).toEqual({
      texture: "leaf",
      sizePx: 5,
      speedMinPxPerS: 16,
      speedMaxPxPerS: 30,
      headingRad: Math.PI / 2,
      headingSpreadRad: 0.6,
      alphaMin: 0.35,
      alphaMax: 0.6,
      swayAmplitudePx: 10,
      swayPeriodMs: 2400,
      tiltRad: 0.5,
      pulsePeriodMs: 0,
    })
    expect(PARTICLE_TUNING.fireflies).toEqual({
      texture: "dot",
      sizePx: 4,
      speedMinPxPerS: 4,
      speedMaxPxPerS: 10,
      headingRad: Math.PI,
      headingSpreadRad: 2 * Math.PI,
      alphaMin: 0.15,
      alphaMax: 0.5,
      swayAmplitudePx: 0,
      swayPeriodMs: 0,
      tiltRad: 0,
      pulsePeriodMs: 2000,
    })
    expect(PARTICLE_TUNING.snow).toEqual({
      texture: "dot",
      sizePx: 3,
      speedMinPxPerS: 20,
      speedMaxPxPerS: 40,
      headingRad: Math.PI / 2,
      headingSpreadRad: 0.4,
      alphaMin: 0.15,
      alphaMax: 0.35,
      swayAmplitudePx: 4,
      swayPeriodMs: 3000,
      tiltRad: 0,
      pulsePeriodMs: 0,
    })
    expect(PARTICLE_TUNING.dust).toEqual({
      texture: "dot",
      sizePx: 3,
      speedMinPxPerS: 1,
      speedMaxPxPerS: 4,
      headingRad: Math.PI,
      headingSpreadRad: 2 * Math.PI,
      alphaMin: 0.12,
      alphaMax: 0.3,
      swayAmplitudePx: 0,
      swayPeriodMs: 0,
      tiltRad: 0,
      pulsePeriodMs: 0,
    })
  })
})

describe("edge torch depth (feature 022)", () => {
  it("draws the torches over the edge band and under the obstacle shadows (FR-006)", () => {
    expect(TORCH_DEPTH).toBe(-78)
    expect(EDGE_DEPTH).toBeLessThan(TORCH_DEPTH)
    expect(TORCH_DEPTH).toBeLessThan(OBSTACLE_SHADOW_DEPTH)
  })
})

// Feature 022 T006 (FR-001, FR-003, FR-004, FR-008, FR-011, FR-014, FR-016; data-model.md "Looks";
// research R2, R8): the four looks' art, checked against the research lists and the rules every look
// follows. Shapes are checked against the built frame sizes in stageAssetsBudget.spec.ts (T007).

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index)
const framesOf = (prefix: string, numbers: readonly number[]): string[] =>
  numbers.map((number) => `${prefix}_${number}`)

const EXPECTED_PROPS: Record<LookId, string[]> = {
  sunlitMeadow: [...framesOf("greenery", range(1, 10)), ...framesOf("decor", range(5, 7))],
  autumnForest: [...framesOf("greenery", range(1, 9)), ...framesOf("decor", range(5, 7))],
  emeraldJungle: [
    ...framesOf("greenery", [1, 2, 3, 4, 5, 7, 8, 9, 10]),
    "decor_5",
  ],
  frostpeakPass: framesOf("greenery", range(1, 9)),
  darkCrypt: [
    ...framesOf("greenery", [1, 3, 4, 6, 7]),
    ...framesOf("decor", [14, 15, 31]),
    ...framesOf("bone", [1, 3, 15, 17, 21, 41]),
  ],
}

const EXPECTED_OBSTACLES: Record<LookId, string[]> = {
  sunlitMeadow: OBSTACLE_FRAMES,
  autumnForest: [...framesOf("stones", range(2, 6)), "decor_1", ...framesOf("tree", range(13, 15))],
  emeraldJungle: [
    ...framesOf("stones", range(4, 10)),
    ...framesOf("tree", [11, 13]),
    "decor_1",
  ],
  frostpeakPass: [...framesOf("stones", range(2, 7)), "decor_9", ...framesOf("tree", range(13, 15))],
  darkCrypt: [
    ...framesOf("decor", [2, 17, 20, 21]),
    ...framesOf("bricks", [3, 5, 7, 9, 10]),
    ...framesOf("stones", [4, 6, 7]),
  ],
}

const NEW_LOOK_IDS: readonly LookId[] = LOOK_IDS.filter((lookId) => lookId !== "sunlitMeadow")

const EXPECTED_PARTICLE_KIND: Record<LookId, ParticleKind> = {
  sunlitMeadow: "pollen",
  autumnForest: "leaves",
  emeraldJungle: "fireflies",
  frostpeakPass: "snow",
  darkCrypt: "dust",
}

const artOf = (lookId: LookId): LookArt => {
  const art = LOOKS[lookId].art
  if (art === null) throw new Error(`The look ${lookId} has art`)
  return art
}

describe.each([...LOOK_IDS])("look data of %s (feature 022)", (lookId) => {
  const art = artOf(lookId)

  it("lists exactly the research R2 props, unique, with positive weights", () => {
    const frames = art.props.map((piece) => piece.frame)
    expect([...frames].sort()).toEqual([...EXPECTED_PROPS[lookId]].sort())
    expect(new Set(frames).size).toBe(frames.length)
    for (const piece of art.props) expect(piece.weight).toBeGreaterThan(0)
  })

  it("lists exactly the research R2 obstacles, unique, with positive weights", () => {
    const frames = art.obstacles.map((piece) => piece.frame)
    expect([...frames].sort()).toEqual([...EXPECTED_OBSTACLES[lookId]].sort())
    expect(new Set(frames).size).toBe(frames.length)
    for (const piece of art.obstacles) expect(piece.weight).toBeGreaterThan(0)
  })

  it("has no prop that is an obstacle frame (FR-003)", () => {
    const obstacleFrames = new Set(art.obstacles.map((piece) => piece.frame))
    for (const piece of art.props) expect(obstacleFrames.has(piece.frame)).toBe(false)
  })

  it("gives every shape positive halves, a valid corner radius and the minimum thickness", () => {
    for (const piece of art.obstacles) {
      const { halfWidth, halfHeight, cornerRadius } = piece.shape
      expect(halfWidth).toBeGreaterThan(0)
      expect(halfHeight).toBeGreaterThan(0)
      expect(cornerRadius).toBeGreaterThan(0)
      expect(cornerRadius).toBeLessThanOrEqual(Math.min(halfWidth, halfHeight))
      expect(Math.min(halfWidth, halfHeight)).toBeGreaterThanOrEqual(OBSTACLE_MIN_HALF_THICKNESS_PX)
    }
  })

  it("asks for obstacles, a clear start area and a pool-sized particle count (FR-011)", () => {
    expect(art.obstacleCount).toBeGreaterThan(0)
    expect(art.startClearRadiusPx).toBeGreaterThan(0)
    expect(art.particleCount).toBeGreaterThan(0)
    expect(art.particleCount).toBeLessThanOrEqual(PARTICLE_POOL_MAX)
  })

  it("keeps the tier shift gentle (FR-004)", () => {
    const { first, last } = LOOKS[lookId].tierEnds
    for (const shift of [16, 8, 0]) {
      expect(channel(last.tint, shift)).toBeGreaterThanOrEqual(0.65 * channel(first.tint, shift))
    }
    expect(last.vignetteAlpha).toBeGreaterThanOrEqual(first.vignetteAlpha)
    expect(last.vignetteAlpha - first.vignetteAlpha).toBeLessThanOrEqual(0.25)
  })

  it("uses its particle kind (FR-005)", () => {
    expect(art.particleKind).toBe(EXPECTED_PARTICLE_KIND[lookId])
  })

  it("has torches on the crypt only (FR-006)", () => {
    if (lookId !== "darkCrypt") {
      expect(art.edgeTorches).toBeNull()
      return
    }
    const torches = art.edgeTorches
    if (torches === null) throw new Error("The crypt has torches")
    expect(torches.handleFrame).toBe("torch")
    expect(torches.fireFrames).toEqual(framesOf("fire", range(1, 7)))
    expect(new Set(torches.fireFrames).size).toBe(torches.fireFrames.length)
    expect(torches.fireFrames.length).toBeGreaterThanOrEqual(2)
    expect(torches.frameMs).toBe(50)
    expect(torches.spacingPx).toBe(375)
  })
})

// The start values of data-model.md "Looks" (tuned by eye in T014)
describe("start values of the four new looks (feature 022)", () => {
  const START_VALUES: Record<
    string,
    {
      groundTint: number
      particleCount: number
      particleColor: number
      vignetteColor: number
      obstacleShadowColor: number
      firstVignette: number
      lastTint: number
      lastVignette: number
    }
  > = {
    autumnForest: {
      groundTint: 0xe4dcc8,
      particleCount: 24,
      particleColor: 0xd9822b,
      vignetteColor: 0x3a2008,
      obstacleShadowColor: 0x2a1a08,
      firstVignette: 0.4,
      lastTint: 0xd8c4a8,
      lastVignette: 0.55,
    },
    emeraldJungle: {
      groundTint: 0xdce0d0,
      particleCount: 20,
      particleColor: 0xfff0c8,
      vignetteColor: 0x0a2a10,
      obstacleShadowColor: 0x0a1a08,
      firstVignette: 0.4,
      lastTint: 0xd8c4a8,
      lastVignette: 0.55,
    },
    frostpeakPass: {
      groundTint: 0xb4bccc,
      particleCount: 28,
      particleColor: 0xffffff,
      vignetteColor: 0x1a2a40,
      obstacleShadowColor: 0x283850,
      firstVignette: 0.4,
      lastTint: 0xc4c8d8,
      lastVignette: 0.55,
    },
    darkCrypt: {
      groundTint: 0xffffff,
      particleCount: 24,
      particleColor: 0xb8b0a0,
      vignetteColor: 0x000000,
      obstacleShadowColor: 0x000000,
      firstVignette: 0.5,
      lastTint: 0xc8c0c8,
      lastVignette: 0.7,
    },
  }

  it.each([...NEW_LOOK_IDS])("starts %s at the data-model values", (lookId) => {
    const art = artOf(lookId)
    const expected = START_VALUES[lookId]
    expect(art.groundTint).toBe(expected.groundTint)
    expect(art.propTint).toBe(0xffffff)
    expect(art.edgeWidthPx).toBe(64)
    expect(art.propCount).toBe(50)
    expect(art.obstacleCount).toBe(32)
    expect(art.startClearRadiusPx).toBe(240)
    expect(art.particleCount).toBe(expected.particleCount)
    expect(art.particleColor).toBe(expected.particleColor)
    expect(art.vignetteColor).toBe(expected.vignetteColor)
    expect(art.obstacleShadowColor).toBe(expected.obstacleShadowColor)
    expect(LOOKS[lookId].tierEnds.first).toEqual({
      tint: 0xffffff,
      vignetteAlpha: expected.firstVignette,
    })
    expect(LOOKS[lookId].tierEnds.last).toEqual({
      tint: expected.lastTint,
      vignetteAlpha: expected.lastVignette,
    })
  })

  it("weights the rock piles, barrels, bowls, puddles and the skull as in research R2", () => {
    const weightOf = (lookId: LookId, frame: string, list: "props" | "obstacles"): number =>
      artOf(lookId)[list].find((piece) => piece.frame === frame)?.weight ?? Number.NaN
    expect(weightOf("autumnForest", "stones_2", "obstacles")).toBe(0.6)
    expect(weightOf("autumnForest", "stones_4", "obstacles")).toBe(0.6)
    expect(weightOf("autumnForest", "decor_1", "obstacles")).toBe(0.6)
    expect(weightOf("autumnForest", "stones_3", "obstacles")).toBe(1)
    for (const frame of ["decor_5", "decor_6", "decor_7"]) {
      expect(weightOf("autumnForest", frame, "props")).toBe(0.5)
    }
    expect(weightOf("emeraldJungle", "decor_5", "props")).toBe(0.3)
    expect(weightOf("emeraldJungle", "decor_1", "obstacles")).toBe(0.6)
    expect(weightOf("frostpeakPass", "stones_2", "obstacles")).toBe(0.6)
    expect(weightOf("frostpeakPass", "decor_9", "obstacles")).toBe(0.6)
    expect(weightOf("darkCrypt", "decor_2", "obstacles")).toBe(0.6)
    expect(weightOf("darkCrypt", "decor_17", "obstacles")).toBe(0.6)
  })
})
