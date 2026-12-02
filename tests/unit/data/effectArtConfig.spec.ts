import { describe, expect, it } from "vitest"
import * as effectArt from "@/data/effectArt.config"
import { LIGHTNING_FRAMES } from "@/game/effects/effectAssets"
import { EFFECTS } from "../../../scripts/effect-art/config.ts"
import { CORPSE_DEPTH } from "@/data/crowd.config"
import { CLEAVE_SHADOW_DEPTH } from "@/data/specialSkills.config"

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

// Feature 019 T004 (data-model "Tuning values"): the arrow and splash start values.
describe("arrow and hit splash tuning values", () => {
  it("plays the splash for 250 to 300 ms (spec FR-008)", () => {
    const durationMs = (effectArt.SPARK_FRAME_COUNT * 1000) / effectArt.SPARK_FPS
    expect(durationMs).toBeGreaterThanOrEqual(250)
    expect(durationMs).toBeLessThanOrEqual(300)
  })

  it("counts the blood frames the effects build produces", () => {
    const blood = EFFECTS.find((effect) => effect.key === "blood")
    expect(blood).toBeDefined()
    expect(effectArt.SPARK_FRAME_COUNT).toBe(blood?.frames.length)
  })

  it("has a spark pool big enough for a crowd of hits", () => {
    expect(effectArt.SPARK_POOL_SIZE).toBeGreaterThanOrEqual(16)
  })

  it("has positive sizes, a start origin inside the frame and the spray angle from the source", () => {
    expect(effectArt.ARROW_LENGTH_PX).toBeGreaterThan(0)
    expect(effectArt.SPARK_SIZE_PX).toBeGreaterThan(0)
    expect(effectArt.SPARK_FPS).toBeGreaterThan(0)
    expect(effectArt.SPARK_ORIGIN_X).toBeGreaterThanOrEqual(0)
    expect(effectArt.SPARK_ORIGIN_X).toBeLessThanOrEqual(1)
    expect(effectArt.SPARK_ORIGIN_Y).toBeGreaterThanOrEqual(0)
    expect(effectArt.SPARK_ORIGIN_Y).toBeLessThanOrEqual(1)
    expect(effectArt.SPARK_SPRAY_ANGLE_RAD).toBeGreaterThanOrEqual(-Math.PI)
    expect(effectArt.SPARK_SPRAY_ANGLE_RAD).toBeLessThanOrEqual(Math.PI)
  })

  it("draws the hit splash at 40 px (feature 019: play-test tuning)", () => {
    expect(effectArt.SPARK_SIZE_PX).toBe(40)
  })

  it("draws the sparks above the arrows (8) and under the hero (10)", () => {
    expect(effectArt.SPARK_DEPTH).toBeGreaterThan(8)
    expect(effectArt.SPARK_DEPTH).toBeLessThan(10)
  })
})

// Feature 023 T004 (data-model "Tuning values"): the fire slash start values. The numbers are
// tuned by eye at the check with the user; these tests pin their shape.
describe("fire slash tuning values", () => {
  it("plays the slash for about 300 ms (spec FR-006)", () => {
    const durationMs = (effectArt.SLASH_FRAME_COUNT * 1000) / effectArt.SLASH_FPS
    expect(durationMs).toBeGreaterThanOrEqual(250)
    expect(durationMs).toBeLessThanOrEqual(350)
  })

  it("counts the slash frames the effects build produces", () => {
    const slash = EFFECTS.find((effect) => effect.key === "slash")
    expect(slash).toBeDefined()
    expect(effectArt.SLASH_FRAME_COUNT).toBe(slash?.frames.length)
  })

  it("has a slash pool that lets at least two slashes overlap", () => {
    expect(effectArt.SLASH_POOL_SIZE).toBeGreaterThanOrEqual(2)
  })

  it("has a start origin inside the frame and a positive fps and reach", () => {
    expect(effectArt.SLASH_FPS).toBeGreaterThan(0)
    expect(effectArt.SLASH_ORIGIN_X).toBeGreaterThanOrEqual(0)
    expect(effectArt.SLASH_ORIGIN_X).toBeLessThanOrEqual(1)
    expect(effectArt.SLASH_ORIGIN_Y).toBeGreaterThanOrEqual(0)
    expect(effectArt.SLASH_ORIGIN_Y).toBeLessThanOrEqual(1)
    expect(effectArt.SLASH_REACH_FRACTION).toBeGreaterThan(0)
    expect(effectArt.SLASH_ART_ARC_DEG).toBeGreaterThan(0)
  })

  it("draws the slash above the hero (10) and under the damage numbers (22)", () => {
    expect(effectArt.SLASH_DEPTH).toBeGreaterThan(10)
    expect(effectArt.SLASH_DEPTH).toBeLessThan(22)
  })
})

// Feature 027 T008: the frame counts of the three new effects match what the effects build produces.
describe("feature 027 effect frame counts", () => {
  it.each([
    ["voidBlast", effectArt.VOID_BLAST_FRAME_COUNT],
    ["groundHit", effectArt.GROUND_HIT_FRAME_COUNT],
    ["earthSpike", effectArt.EARTH_SPIKE_FRAME_COUNT],
    ["manaShield", effectArt.MANA_SHIELD_FRAME_COUNT],
  ])("counts the %s frames the effects build produces", (key, count) => {
    const effect = EFFECTS.find((entry) => entry.key === key)
    expect(effect).toBeDefined()
    expect(count).toBe(effect?.frames.length)
  })
})

// Feature 040 Revision 1 T019 (spec FR-012a, research R16 and "Revision 1, plan-review round 2"):
// the Void Storm "Dark void" look values: shadow colour, sizes, alphas, pools and depth. The ramp
// stops are pinned in effectRecolour.rules.spec.ts.
describe("Void Storm dark void look values", () => {
  it("draws the void shadows over the enemies (6), under the hero (10) and the halos and beams", () => {
    expect(effectArt.VOID_SHADOW_DEPTH).toBe(9)
    expect(effectArt.VOID_SHADOW_DEPTH).toBeGreaterThan(6)
    expect(effectArt.VOID_SHADOW_DEPTH).toBeLessThan(10)
    expect(effectArt.VOID_SHADOW_DEPTH).toBeLessThan(effectArt.HALO_DEPTH)
    expect(effectArt.HALO_DEPTH).toBeLessThan(effectArt.BEAM_DEPTH)
  })

  it("has the preview-B shadow colour, sizes and alphas", () => {
    expect(effectArt.VOID_SHADOW_COLOR).toBe(0x14001f)
    expect(effectArt.VOID_BEAM_SHADOW_EXTRA_LENGTH_PX).toBe(20)
    expect(effectArt.VOID_BEAM_SHADOW_WIDTH_PX).toBe(32)
    expect(effectArt.VOID_BEAM_SHADOW_ALPHA).toBe(0.75)
    expect(effectArt.VOID_HALO_SHADOW_SIZE_PX).toBe(60)
    expect(effectArt.VOID_HALO_SHADOW_ALPHA).toBe(0.7)
    expect(effectArt.VOID_SHADOW_TEXTURE_SIZE).toBeGreaterThan(0)
  })

  it("has shadow pools for two overlapping Void Storm casts (12 beams and 12 halos each)", () => {
    expect(effectArt.VOID_BEAM_SHADOW_POOL_SIZE).toBe(32)
    expect(effectArt.VOID_HALO_SHADOW_POOL_SIZE).toBe(32)
    expect(effectArt.VOID_BEAM_SHADOW_POOL_SIZE).toBeGreaterThanOrEqual(2 * 12)
    expect(effectArt.VOID_HALO_SHADOW_POOL_SIZE).toBeGreaterThanOrEqual(2 * 12)
  })

  it("keeps the fill tint mode as TINT_MODE_FILL (Phaser.TintModes.FILL) and drops the old names", () => {
    expect(effectArt.TINT_MODE_FILL).toBe(1)
    expect("EFFECT_TINT_MODE" in effectArt).toBe(false)
    expect("EFFECT_DEFAULT_TINT_MODE" in effectArt).toBe(false)
  })
})

// Feature 040 Revision 1 T020 (spec FR-015a, research R17 and "Revision 1, plan-review round 2"):
// the Hunter's Volley "Gold comet + sparkles" look values (preview C), its pools and its depths.
describe("Hunter's Volley gold comet look values", () => {
  it("has the preview-C arrow fill and the 1.3x arrow", () => {
    expect(effectArt.VOLLEY_ARROW_FILL).toBe(0xffe27a)
    expect(effectArt.VOLLEY_ARROW_SCALE).toBe(1.3)
  })

  it("has the preview-C glow: a 72 x 28 px ellipse, gold, alpha 0.56", () => {
    expect(effectArt.VOLLEY_GLOW_WIDTH_PX).toBe(72)
    expect(effectArt.VOLLEY_GLOW_HEIGHT_PX).toBe(28)
    expect(effectArt.VOLLEY_GLOW_COLOR).toBe(0xffc23a)
    expect(effectArt.VOLLEY_GLOW_ALPHA).toBe(0.56)
  })

  it("has the preview-C trail: 90 px, 12 px at the head to 3 px, gold to orange, alpha 0.77", () => {
    expect(effectArt.VOLLEY_TRAIL_LENGTH_PX).toBe(90)
    expect(effectArt.VOLLEY_TRAIL_HEAD_WIDTH_PX).toBe(12)
    expect(effectArt.VOLLEY_TRAIL_TAIL_WIDTH_PX).toBe(3)
    expect(effectArt.VOLLEY_TRAIL_HEAD_COLOR).toBe(0xffd24a)
    expect(effectArt.VOLLEY_TRAIL_TAIL_COLOR).toBe(0xff9a1a)
    expect(effectArt.VOLLEY_TRAIL_ALPHA).toBe(0.77)
  })

  it("has the preview-C sparkles: radius 3 to 6 px, pale gold, one every 100 ms, fading over 300 ms", () => {
    expect(effectArt.VOLLEY_SPARKLE_MIN_RADIUS_PX).toBe(3)
    expect(effectArt.VOLLEY_SPARKLE_MAX_RADIUS_PX).toBe(6)
    expect(effectArt.VOLLEY_SPARKLE_COLOR).toBe(0xfff0a0)
    expect(effectArt.VOLLEY_SPARKLE_INTERVAL_MS).toBe(100)
    expect(effectArt.VOLLEY_SPARKLE_FADE_MS).toBe(300)
  })

  it("has pools for every volley arrow in flight and their sparkles (research R17 sizing)", () => {
    // A level-50 Archer with Haste: about 23 volley arrows in flight (1,400 ms each)
    expect(effectArt.VOLLEY_ARROW_POOL_SIZE).toBe(32)
    expect(effectArt.VOLLEY_ARROW_POOL_SIZE).toBeGreaterThanOrEqual(23)
    // About 3 live sparkles per arrow (one every 100 ms, fading over 300 ms)
    const liveSparklesPerArrow =
      effectArt.VOLLEY_SPARKLE_FADE_MS / effectArt.VOLLEY_SPARKLE_INTERVAL_MS
    expect(effectArt.VOLLEY_SPARKLE_POOL_SIZE).toBe(128)
    expect(effectArt.VOLLEY_SPARKLE_POOL_SIZE).toBeGreaterThanOrEqual(
      effectArt.VOLLEY_ARROW_POOL_SIZE * liveSparklesPerArrow
    )
  })

  it("draws the glow and trail over the enemies (6) and under the arrows (8), the sparkles just over the arrows", () => {
    expect(effectArt.VOLLEY_TRAIL_DEPTH).toBe(7)
    expect(effectArt.VOLLEY_GLOW_DEPTH).toBe(7)
    expect(effectArt.VOLLEY_SPARKLE_DEPTH).toBe(8.5)
    for (const depth of [effectArt.VOLLEY_TRAIL_DEPTH, effectArt.VOLLEY_GLOW_DEPTH]) {
      expect(depth).toBeGreaterThan(6)
      expect(depth).toBeLessThan(8)
    }
    expect(effectArt.VOLLEY_SPARKLE_DEPTH).toBeGreaterThan(8)
    // Under the arrow hit splash (9) and the hero (10)
    expect(effectArt.VOLLEY_SPARKLE_DEPTH).toBeLessThan(effectArt.SPARK_DEPTH)
    expect(effectArt.VOLLEY_SPARKLE_DEPTH).toBeLessThan(10)
  })
})

// Feature 040 Revision 2 T025 (spec FR-019a, research R20): the Trinity Slash "Inferno + ember
// sparks" look values (preview L): the embers, the ground shadow, their pools and depths. The ramp
// stops are pinned in effectRecolour.rules.spec.ts.
describe("Trinity Slash inferno look values", () => {
  // The slash plays its 12 frames at 40 fps: 300 ms after it shows
  const slashPlayMs = (effectArt.SLASH_FRAME_COUNT * 1000) / effectArt.SLASH_FPS

  it("has the preview-L embers: gold stars of radius 5 to 10 px with a 1.3x halo at alpha 0.55", () => {
    expect(effectArt.INFERNO_EMBER_COLOR).toBe(0xffc23a)
    expect(effectArt.INFERNO_EMBER_MIN_RADIUS_PX).toBe(5)
    expect(effectArt.INFERNO_EMBER_MAX_RADIUS_PX).toBe(10)
    expect(effectArt.INFERNO_EMBER_HALO_SCALE).toBe(1.3)
    expect(effectArt.INFERNO_EMBER_HALO_ALPHA).toBe(0.55)
  })

  it("shows 12 embers per slash, 0.55 to 1.05 of the reach from the hero", () => {
    expect(effectArt.INFERNO_EMBERS_PER_SLASH).toBe(12)
    expect(effectArt.INFERNO_EMBER_MIN_DISTANCE_SHARE).toBe(0.55)
    expect(effectArt.INFERNO_EMBER_MAX_DISTANCE_SHARE).toBe(1.05)
  })

  it("starts the embers over the first half of the slash and fades each over 150 ms", () => {
    expect(effectArt.INFERNO_EMBER_STAGGER_MS).toBe(150)
    expect(effectArt.INFERNO_EMBER_FADE_MS).toBe(150)
    expect(effectArt.INFERNO_EMBER_STAGGER_MS).toBe(slashPlayMs / 2)
  })

  it("lets the last ember fade out before the slash ends (287.5 ms of 300 ms)", () => {
    const lastEmberStartMs =
      ((effectArt.INFERNO_EMBERS_PER_SLASH - 1) / effectArt.INFERNO_EMBERS_PER_SLASH) *
      effectArt.INFERNO_EMBER_STAGGER_MS
    const lastEmberGoneMs = lastEmberStartMs + effectArt.INFERNO_EMBER_FADE_MS

    expect(lastEmberGoneMs).toBe(287.5)
    expect(lastEmberGoneMs).toBeLessThan(slashPlayMs)
  })

  it("has the preview-L ground shadow: dark red, 1.9x the reach across, alpha 0.18", () => {
    expect(effectArt.INFERNO_SHADOW_COLOR).toBe(0x1a0000)
    // 2 x 0.95 of the reach: inside the ring of slashes
    expect(effectArt.INFERNO_SHADOW_DIAMETER_SCALE).toBe(1.9)
    expect(effectArt.INFERNO_SHADOW_ALPHA).toBe(0.18)
    expect(effectArt.INFERNO_SHADOW_TEXTURE_SIZE).toBeGreaterThan(0)
  })

  it("has pools for every slash of the slash pool: 12 embers each and one shadow each", () => {
    expect(effectArt.INFERNO_EMBER_POOL_SIZE).toBe(144)
    expect(effectArt.INFERNO_EMBER_POOL_SIZE).toBe(
      effectArt.INFERNO_EMBERS_PER_SLASH * effectArt.SLASH_POOL_SIZE
    )
    expect(effectArt.INFERNO_SHADOW_POOL_SIZE).toBe(12)
    expect(effectArt.INFERNO_SHADOW_POOL_SIZE).toBe(effectArt.SLASH_POOL_SIZE)
  })

  it("draws the shadow on the ground layer: under the corpses (5.9) and the enemies (6)", () => {
    expect(effectArt.INFERNO_SHADOW_DEPTH).toBe(5)
    // The ground layer of Titan's Cleave's shadow
    expect(effectArt.INFERNO_SHADOW_DEPTH).toBe(CLEAVE_SHADOW_DEPTH)
    expect(CORPSE_DEPTH).toBe(5.9)
    expect(effectArt.INFERNO_SHADOW_DEPTH).toBeLessThan(CORPSE_DEPTH)
    expect(effectArt.INFERNO_SHADOW_DEPTH).toBeLessThan(6)
  })

  it("draws the embers over the slash (12) and under the damage numbers (22)", () => {
    expect(effectArt.INFERNO_EMBER_DEPTH).toBe(12.5)
    expect(effectArt.SLASH_DEPTH).toBe(12)
    expect(effectArt.INFERNO_EMBER_DEPTH).toBeGreaterThan(effectArt.SLASH_DEPTH)
    expect(effectArt.INFERNO_EMBER_DEPTH).toBeLessThan(22)
  })
})
