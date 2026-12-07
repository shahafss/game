import { describe, it, expect } from "vitest"
import { SkillCooldown } from "@/game/systems/SkillCooldown"

const COOLDOWN_MS = 5000

describe("SkillCooldown", () => {
  it("is ready when created", () => {
    const cooldown = new SkillCooldown(COOLDOWN_MS)
    expect(cooldown.isReady).toBe(true)
    expect(cooldown.remainingMs).toBe(0)
    expect(cooldown.cooldownMs).toBe(COOLDOWN_MS)
    expect(cooldown.isHeld).toBe(false)
  })

  it("throws for a non-positive cooldown", () => {
    expect(() => new SkillCooldown(0)).toThrow()
    expect(() => new SkillCooldown(-1)).toThrow()
  })

  it("throws for a NaN cooldown", () => {
    expect(() => new SkillCooldown(NaN)).toThrow()
  })

  describe("tryActivate", () => {
    it("starts the cooldown and rejects a second activation without changing state", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      expect(cooldown.tryActivate()).toBe(true)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS)
      expect(cooldown.isReady).toBe(false)

      cooldown.update(1000)
      expect(cooldown.tryActivate()).toBe(false)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS - 1000)
    })

    it("is rejected while held", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.hold()
      expect(cooldown.tryActivate()).toBe(false)
      expect(cooldown.remainingMs).toBe(0)
    })
  })

  describe("update", () => {
    it("counts down and never goes negative", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.tryActivate()
      cooldown.update(2000)
      expect(cooldown.remainingMs).toBe(3000)
      cooldown.update(4000)
      expect(cooldown.remainingMs).toBe(0)
      expect(cooldown.isReady).toBe(true)
    })

    it("ignores zero and negative deltas", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.tryActivate()
      cooldown.update(0)
      cooldown.update(-5)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS)
    })

    it("ignores a NaN delta", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.tryActivate()
      cooldown.update(NaN)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS)
      expect(cooldown.isReady).toBe(false)
    })
  })

  describe("hold and release", () => {
    it("freezes the countdown while held and resumes after release", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.tryActivate()
      cooldown.hold()
      cooldown.update(3000)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS)
      expect(cooldown.isHeld).toBe(true)

      cooldown.release()
      expect(cooldown.isHeld).toBe(false)
      cooldown.update(1000)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS - 1000)
    })

    it("treats release as a no-op when not held", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.tryActivate()
      cooldown.release()
      expect(cooldown.isHeld).toBe(false)
      expect(cooldown.remainingMs).toBe(COOLDOWN_MS)
    })
  })

  describe("reset", () => {
    it("returns to ready and not held", () => {
      const cooldown = new SkillCooldown(COOLDOWN_MS)
      cooldown.tryActivate()
      cooldown.hold()
      cooldown.reset()
      expect(cooldown.isReady).toBe(true)
      expect(cooldown.remainingMs).toBe(0)
      expect(cooldown.isHeld).toBe(false)
    })
  })
})

describe("SkillCooldown restore (feature 038 T006, FR-008)", () => {
  it("sets the remaining time, rounded and clamped to [0, cooldownMs]", () => {
    const cooldown = new SkillCooldown(COOLDOWN_MS)
    cooldown.restore(1234.6)
    expect(cooldown.remainingMs).toBe(1235)
    cooldown.restore(COOLDOWN_MS + 900)
    expect(cooldown.remainingMs).toBe(COOLDOWN_MS)
    cooldown.restore(-40)
    expect(cooldown.remainingMs).toBe(0)
    expect(cooldown.isReady).toBe(true)
  })

  it("treats a non-finite value as 0 (ready)", () => {
    const cooldown = new SkillCooldown(COOLDOWN_MS)
    cooldown.tryActivate()
    cooldown.restore(Number.NaN)
    expect(cooldown.remainingMs).toBe(0)
    cooldown.tryActivate()
    cooldown.restore(Number.POSITIVE_INFINITY)
    expect(cooldown.remainingMs).toBe(0)
  })

  it("clears held and then counts down", () => {
    const cooldown = new SkillCooldown(COOLDOWN_MS)
    cooldown.tryActivate()
    cooldown.hold()
    cooldown.restore(2000)
    expect(cooldown.isHeld).toBe(false)
    cooldown.update(500)
    expect(cooldown.remainingMs).toBe(1500)
  })
})
