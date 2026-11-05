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
