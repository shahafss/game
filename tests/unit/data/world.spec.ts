import { describe, it, expect } from "vitest"
import { WORLD_HALF_PX, WORLD_MAX_PX, WORLD_MIN_PX, WORLD_SIZE_PX } from "@/data/world.config"

// Feature 020 T002 (research R13): the playable field's size lives in one pure place, so the
// scene and the stage-look layout rule agree on it.

describe("world constants", () => {
  it("describes the 3,000 px square field centred on the origin", () => {
    expect(WORLD_HALF_PX).toBe(1500)
    expect(WORLD_MIN_PX).toBe(-1500)
    expect(WORLD_MAX_PX).toBe(1500)
    expect(WORLD_SIZE_PX).toBe(3000)
  })
})
