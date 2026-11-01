import { describe, expect, it } from "vitest"
import { SPARK_FRAME_COUNT } from "@/data/effectArt.config"
import { ARROW_FRAME, BLOOD_FRAMES } from "@/game/effects/effectAssets"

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
})
