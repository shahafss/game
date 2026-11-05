import { describe, expect, it } from "vitest"
import {
  EARTH_SPIKE_FRAME_COUNT,
  GROUND_HIT_FRAME_COUNT,
  MANA_SHIELD_FRAME_COUNT,
  SLASH_FRAME_COUNT,
  SPARK_FRAME_COUNT,
  VOID_BLAST_FRAME_COUNT,
} from "@/data/effectArt.config"
import {
  ARROW_FRAME,
  BLOOD_FRAMES,
  EARTH_SPIKE_FRAMES,
  GROUND_HIT_FRAMES,
  MANA_SHIELD_FRAMES,
  SLASH_FRAMES,
  VOID_BLAST_FRAMES,
} from "@/game/effects/effectAssets"

// Feature 019 T005 (research R10): the frame names of the arrow and the hit splash in the effects
// atlas, as the effects build names them (`${key}/${index}`).

describe("effect asset frame names", () => {
  it("names the arrow frame arrow/0", () => {
    expect(ARROW_FRAME).toBe("arrow/0")
  })

  it("names the splash frames blood/0 to blood/7, one per SPARK_FRAME_COUNT", () => {
    expect(BLOOD_FRAMES).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((index) => `blood/${index}`))
    expect(BLOOD_FRAMES).toHaveLength(SPARK_FRAME_COUNT)
  })

  // feature 023 T005 (research R8): the fire slash frames
  it("names the slash frames slash/0 to slash/11, one per SLASH_FRAME_COUNT", () => {
    expect(SLASH_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `slash/${index}`)
    )
    expect(SLASH_FRAMES).toHaveLength(SLASH_FRAME_COUNT)
  })

  // feature 027: the Void Blink blast, the Titan's Cleave crack and spikes
  it("names the voidBlast frames voidBlast/0 to voidBlast/9, one per VOID_BLAST_FRAME_COUNT", () => {
    expect(VOID_BLAST_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((index) => `voidBlast/${index}`)
    )
    expect(VOID_BLAST_FRAMES).toHaveLength(VOID_BLAST_FRAME_COUNT)
  })

  it("names the groundHit frames groundHit/0 to groundHit/7, one per GROUND_HIT_FRAME_COUNT", () => {
    expect(GROUND_HIT_FRAMES).toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((index) => `groundHit/${index}`))
    expect(GROUND_HIT_FRAMES).toHaveLength(GROUND_HIT_FRAME_COUNT)
  })

  it("names the earthSpike frames earthSpike/0 to earthSpike/11, one per EARTH_SPIKE_FRAME_COUNT", () => {
    expect(EARTH_SPIKE_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `earthSpike/${index}`)
    )
    expect(EARTH_SPIKE_FRAMES).toHaveLength(EARTH_SPIKE_FRAME_COUNT)
  })

  it("names the manaShield frames manaShield/0 to manaShield/11, one per MANA_SHIELD_FRAME_COUNT", () => {
    expect(MANA_SHIELD_FRAMES).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((index) => `manaShield/${index}`)
    )
    expect(MANA_SHIELD_FRAMES).toHaveLength(MANA_SHIELD_FRAME_COUNT)
  })
})
