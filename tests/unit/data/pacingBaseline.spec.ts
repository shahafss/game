import { describe, expect, it } from "vitest"
import {
  BASELINE_DAY_ANCHORS,
  BASELINE_MINUTES_TO_FIRST_LOW_SCROLL,
  PACING_BASELINE,
} from "./fixtures/pacingBaseline"

// Feature 015 T002 pinned the wave model's pacing; T013 (research R9, SC-007) replaces that check
// ("feature 015: waves replaced by stage time", FR-049: the wave model it compared against is gone)
// with a check that the fixture itself is unchanged. The time model is compared with the fixture in
// materialPacing.spec.ts, heroLevels.spec.ts and gearScarcity.spec.ts.

/** FNV-1a over the fixture's JSON, so any edit of a baseline number is caught. */
const fingerprint = (text: string): string => {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16)
}

describe("the pacing baseline fixture is unchanged", () => {
  it("covers stages 1, 10, 20, 30, 40 and 50", () => {
    expect(Object.keys(PACING_BASELINE).map(Number)).toEqual([1, 10, 20, 30, 40, 50])
  })

  it("keeps the pinned fingerprint", () => {
    const text = JSON.stringify([
      PACING_BASELINE,
      BASELINE_MINUTES_TO_FIRST_LOW_SCROLL,
      BASELINE_DAY_ANCHORS,
    ])
    expect(fingerprint(text)).toBe("c0395337")
  })

  it("keeps a few readable values", () => {
    expect(PACING_BASELINE[1].scrollsPerHour).toBe(1.568)
    expect(PACING_BASELINE[50].gearPerHour.legendary).toBe(0.2189)
    expect(PACING_BASELINE[20].chestPerHour.hard.gold).toBe(13640)
    expect(BASELINE_MINUTES_TO_FIRST_LOW_SCROLL).toBe(45.01)
    expect(BASELINE_DAY_ANCHORS.stage5LowTo10).toBe(9.327)
  })
})
