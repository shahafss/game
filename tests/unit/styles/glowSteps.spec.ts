import { describe, expect, it } from "vitest"
import { cache } from "@emotion/css"
import {
  ANVIL_FLASH_NEUTRAL,
  AURA_STEPS,
  GLOW_STEPS,
  getAnvilFlashColor,
  getAuraStep,
  getGlowStep,
  getGlowStyle,
  getHeroItemGlowStyle,
} from "@/styles/tokens"

// Feature 010 T011 (FR-011, research R7, contracts/visuals.md "Glow steps"): one glow step per
// level from +6 to +15, none below, and every step visibly stronger than the one below.

const LEVELS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

// A static glow (no CSS pulse) counts as the slowest possible pulse.
const cssPeriod = (level: number): number => getGlowStep(level)?.cssPulseSeconds ?? Infinity

describe("getGlowStep", () => {
  it("is null for levels 0 to 5", () => {
    for (const level of [0, 1, 2, 3, 4, 5]) expect(getGlowStep(level)).toBeNull()
  })

  it("is defined for levels 6 to 15", () => {
    for (const level of LEVELS) expect(getGlowStep(level)).not.toBeNull()
    expect(GLOW_STEPS).toHaveLength(10)
  })

  it("clamps levels above 15 to the +15 step", () => {
    expect(getGlowStep(16)).toBe(getGlowStep(15))
  })
})

describe("GLOW_STEPS ordering rules", () => {
  it("gives every step a different colour", () => {
    const colours = GLOW_STEPS.map((step) => step.color)
    expect(new Set(colours).size).toBe(GLOW_STEPS.length)
    expect(new Set(GLOW_STEPS.map((step) => step.phaserColor)).size).toBe(GLOW_STEPS.length)
  })

  it("makes blur, spread, scaleMul and alphaMax rise strictly from step to step", () => {
    for (const level of LEVELS.slice(1)) {
      const lower = getGlowStep(level - 1)
      const higher = getGlowStep(level)
      expect(higher?.blurRem, `blur +${level}`).toBeGreaterThan(lower?.blurRem ?? Infinity)
      expect(higher?.spreadRem, `spread +${level}`).toBeGreaterThan(lower?.spreadRem ?? Infinity)
      expect(higher?.scaleMul, `scaleMul +${level}`).toBeGreaterThan(lower?.scaleMul ?? Infinity)
      expect(higher?.alphaMax, `alphaMax +${level}`).toBeGreaterThan(lower?.alphaMax ?? Infinity)
    }
  })

  it("never lets the pulse period get longer", () => {
    for (const level of LEVELS.slice(1)) {
      expect(cssPeriod(level), `css +${level}`).toBeLessThanOrEqual(cssPeriod(level - 1))
      expect(getGlowStep(level)?.durationMs, `phaser +${level}`).toBeLessThanOrEqual(
        getGlowStep(level - 1)?.durationMs ?? 0
      )
    }
  })

  it("keeps +6 static and every higher step pulsing", () => {
    expect(getGlowStep(6)?.cssPulseSeconds).toBeNull()
    for (const level of LEVELS.slice(1)) expect(getGlowStep(level)?.cssPulseSeconds).not.toBeNull()
  })

  it("gives +15 a second outer ring and no other step", () => {
    for (const level of LEVELS) {
      expect(getGlowStep(level)?.outerRing === true).toBe(level === 15)
    }
  })
})

describe("getGlowStyle", () => {
  it("is the empty class up to +5", () => {
    expect(getGlowStyle(5)).toBe(getGlowStyle(0))
    expect(getGlowStyle(5)).toBe("")
  })

  it("returns a class of its own for every step", () => {
    const classes = LEVELS.map((level) => getGlowStyle(level))
    expect(new Set(classes).size).toBe(LEVELS.length)
    expect(getGlowStyle(6)).not.toBe(getGlowStyle(7))
    expect(getGlowStyle(16)).toBe(getGlowStyle(15))
  })
})

// Feature 010 T018 (FR-011, research R12, contracts/visuals.md "Item glow on the hero"): the
// weapon and armor outline. The values are the contract's starting table; the ordering rules
// are what must keep holding when the values are tuned at Phase D.
const OUTLINE_TABLE: Record<number, { min: number; max: number; rem: number }> = {
  6: { min: 1.0, max: 1.5, rem: 0.15 },
  7: { min: 1.3, max: 1.9, rem: 0.18 },
  8: { min: 1.6, max: 2.3, rem: 0.21 },
  9: { min: 1.9, max: 2.7, rem: 0.25 },
  10: { min: 2.2, max: 3.1, rem: 0.29 },
  11: { min: 2.5, max: 3.5, rem: 0.33 },
  12: { min: 2.8, max: 3.9, rem: 0.38 },
  13: { min: 3.1, max: 4.3, rem: 0.44 },
  14: { min: 3.5, max: 4.8, rem: 0.5 },
  15: { min: 4.0, max: 5.5, rem: 0.6 },
}

describe("GLOW_STEPS outline values", () => {
  it("match the contract table", () => {
    for (const level of LEVELS) {
      const step = getGlowStep(level)
      expect(step?.outlineStrengthMin, `min +${level}`).toBe(OUTLINE_TABLE[level].min)
      expect(step?.outlineStrengthMax, `max +${level}`).toBe(OUTLINE_TABLE[level].max)
      expect(step?.outlineRem, `rem +${level}`).toBe(OUTLINE_TABLE[level].rem)
    }
  })

  it("rise strictly from step to step", () => {
    for (const level of LEVELS.slice(1)) {
      const lower = getGlowStep(level - 1)
      const higher = getGlowStep(level)
      expect(higher?.outlineStrengthMin, `min +${level}`).toBeGreaterThan(
        lower?.outlineStrengthMin ?? Infinity
      )
      expect(higher?.outlineStrengthMax, `max +${level}`).toBeGreaterThan(
        lower?.outlineStrengthMax ?? Infinity
      )
      expect(higher?.outlineRem, `rem +${level}`).toBeGreaterThan(lower?.outlineRem ?? Infinity)
    }
  })

  it("pulses within a step: the minimum is below the maximum", () => {
    for (const step of GLOW_STEPS) {
      expect(step.outlineStrengthMin, `+${step.level}`).toBeLessThan(step.outlineStrengthMax)
    }
  })
})

describe("getHeroItemGlowStyle", () => {
  const registeredStyle = (className: string): string =>
    (cache.registered[className] ?? "").replace(/\s+/g, "")

  it("is the empty class from 0 to 5", () => {
    for (const level of [0, 1, 2, 3, 4, 5]) expect(getHeroItemGlowStyle(level)).toBe("")
  })

  it("returns one class per step from 6 to 15, the same on repeated calls", () => {
    const classes = LEVELS.map((level) => getHeroItemGlowStyle(level))
    for (const className of classes) expect(className).not.toBe("")
    expect(new Set(classes).size).toBe(LEVELS.length)
    for (const level of LEVELS) {
      expect(getHeroItemGlowStyle(level)).toBe(getHeroItemGlowStyle(level))
    }
    expect(getHeroItemGlowStyle(16)).toBe(getHeroItemGlowStyle(15))
  })

  it("is a drop-shadow in the step colour, sized by the step's outline radius", () => {
    for (const level of LEVELS) {
      const step = getGlowStep(level)
      const style = registeredStyle(getHeroItemGlowStyle(level))
      expect(style, `+${level}`).toContain("drop-shadow(00")
      expect(style, `+${level}`).toContain(step?.color ?? "")
      expect(style, `+${level}`).toContain(`${step?.outlineRem}rem`)
    }
  })

  it("is its own class, distinct from the lobby tile glow", () => {
    expect(getHeroItemGlowStyle(8)).not.toBe(getGlowStyle(8))
  })
})

describe("getAnvilFlashColor", () => {
  it("is the neutral parchment colour up to +5 and the step colour from +6", () => {
    expect(ANVIL_FLASH_NEUTRAL).toBe("rgba(232, 227, 208, 0.7)")
    for (const level of [1, 3, 5]) expect(getAnvilFlashColor(level)).toBe(ANVIL_FLASH_NEUTRAL)
    expect(getAnvilFlashColor(8)).toBe(getGlowStep(8)?.cssColor)
  })
})

// T012 (FR-015, contracts/visuals.md "Hero aura"): 5 aura steps, +11 to +15, each stronger.
describe("AURA_STEPS", () => {
  const STEPS = [11, 12, 13, 14, 15]

  it("covers 11 to 15 and nothing else", () => {
    expect(AURA_STEPS.map((step) => step.step)).toEqual(STEPS)
    for (const step of STEPS) expect(getAuraStep(step)?.step).toBe(step)
    expect(getAuraStep(10)).toBeNull()
    expect(getAuraStep(16)).toBeNull()
  })

  it("makes scale, alpha, lobby size and opacity rise strictly", () => {
    for (const step of STEPS.slice(1)) {
      const lower = getAuraStep(step - 1)
      const higher = getAuraStep(step)
      expect(higher?.runScale, `scale ${step}`).toBeGreaterThan(lower?.runScale ?? Infinity)
      expect(higher?.runAlphaMin, `alphaMin ${step}`).toBeGreaterThan(
        lower?.runAlphaMin ?? Infinity
      )
      expect(higher?.runAlphaMax, `alphaMax ${step}`).toBeGreaterThan(
        lower?.runAlphaMax ?? Infinity
      )
      expect(higher?.lobbySizePercent, `size ${step}`).toBeGreaterThan(
        lower?.lobbySizePercent ?? Infinity
      )
      expect(higher?.lobbyOpacityMin, `opacityMin ${step}`).toBeGreaterThan(
        lower?.lobbyOpacityMin ?? Infinity
      )
      expect(higher?.lobbyOpacityMax, `opacityMax ${step}`).toBeGreaterThan(
        lower?.lobbyOpacityMax ?? Infinity
      )
    }
  })

  it("never lets the pulse get slower", () => {
    for (const step of STEPS.slice(1)) {
      expect(getAuraStep(step)?.runPulseMs, `run ${step}`).toBeLessThanOrEqual(
        getAuraStep(step - 1)?.runPulseMs ?? 0
      )
      expect(getAuraStep(step)?.lobbyPulseSeconds, `lobby ${step}`).toBeLessThanOrEqual(
        getAuraStep(step - 1)?.lobbyPulseSeconds ?? 0
      )
    }
  })

  it("gives every step a different inner colour", () => {
    expect(new Set(AURA_STEPS.map((step) => step.innerColor)).size).toBe(AURA_STEPS.length)
  })
})
