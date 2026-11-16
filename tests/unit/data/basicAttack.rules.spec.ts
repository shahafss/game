import { describe, it, expect } from "vitest"
import { cooldownAfterAttempt } from "@/data/basicAttack.rules"

// Feature 036 (FR-017, FR-019): a bow or staff with no target keeps its attack ready.

describe("cooldownAfterAttempt", () => {
  it("keeps today's carry after an attack", () => {
    expect(cooldownAfterAttempt(1200, 1000, true)).toBe(200)
  })

  it("holds at most one attack after a long wait without a target", () => {
    expect(cooldownAfterAttempt(5000, 1000, false)).toBe(1000)
  })

  it("caps the carry after an attack so a long pause cannot fire a burst", () => {
    expect(cooldownAfterAttempt(5000, 1000, true)).toBe(1000)
  })

  it("keeps a charging cooldown as it is when no attack was made", () => {
    expect(cooldownAfterAttempt(999, 1000, false)).toBe(999)
  })

  it("starts from nothing after an attack that used exactly one cooldown", () => {
    expect(cooldownAfterAttempt(1000, 1000, true)).toBe(0)
  })
})
