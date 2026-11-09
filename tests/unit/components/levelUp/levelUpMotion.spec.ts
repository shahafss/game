import { describe, it, expect } from "vitest"
import {
  CARD_RISE_MS,
  CARD_STAGGER_MS,
  CHEST_EXIT_MS,
  HEADER_FADE_MS,
  HOVER_LIFT_MS,
  MEGA_SWEEP_MS,
  PICK_ANIM_MS,
  PIP_POP_MS,
  PIP_POP_STAGGER_MS,
  RISE_EASING,
  TITLE_GLINT_MS,
  entryDelayMs,
  pipPopDelayMs,
  pipPopKeyframes,
  reducedMotion,
  reducedMotionOut,
  titleGlintKeyframes,
} from "@/components/game/levelUp/levelUpMotion"
import { colors } from "@/styles/tokens"

// Feature 030 (research R5, R7, R8): motion constants and delay helpers.
describe("levelUpMotion", () => {
  it("has the timings of research R5", () => {
    expect(CARD_RISE_MS).toBe(420)
    expect(CARD_STAGGER_MS).toBe(90)
    expect(HEADER_FADE_MS).toBe(200)
    expect(PICK_ANIM_MS).toBe(450)
    expect(PIP_POP_MS).toBe(260)
    expect(PIP_POP_STAGGER_MS).toBe(160)
    expect(CHEST_EXIT_MS).toBe(250)
    expect(MEGA_SWEEP_MS).toBe(3200)
  })

  it("keeps the entry within 700 ms for three cards (FR-019)", () => {
    expect(2 * CARD_STAGGER_MS + CARD_RISE_MS).toBeLessThanOrEqual(700)
  })

  it("keeps the pick animation within 700 ms (FR-020)", () => {
    expect(PICK_ANIM_MS).toBeLessThanOrEqual(700)
  })

  it("staggers the card entry by index", () => {
    expect(entryDelayMs(0)).toBe(0)
    expect(entryDelayMs(1)).toBe(90)
    expect(entryDelayMs(2)).toBe(180)
  })

  it("starts the chest pip pop when the last card has risen", () => {
    expect(pipPopDelayMs(0)).toBe(600)
    expect(pipPopDelayMs(1)).toBe(760)
    expect(pipPopDelayMs(2)).toBe(920)
  })

  it("exports the rise easing with an overshoot", () => {
    expect(RISE_EASING).toBe("cubic-bezier(0.34, 1.56, 0.64, 1)")
  })

  it("fades in under reduced motion for entries and out for exits", () => {
    const query = "@media (prefers-reduced-motion: reduce)"
    expect(reducedMotion[query].animationDuration).toBe("150ms")
    expect(reducedMotionOut[query].animationDuration).toBe("150ms")
    expect(reducedMotionOut[query].animationName).not.toBe(reducedMotion[query].animationName)
    expect(reducedMotionOut[query].animationFillMode).toBe("forwards")
  })

  it("keeps the pip pop on translate3d (Principle V)", () => {
    expect(pipPopKeyframes).toBeTruthy()
    // keyframes() returns a generated name; read the rule text from the injected styles
    const rules = Array.from(document.styleSheets).flatMap((sheet) =>
      Array.from(sheet.cssRules).map((rule) => rule.cssText)
    )
    const popRule = rules.find(
      (text) => text.includes(pipPopKeyframes) && text.includes("@keyframes")
    )
    expect(popRule).toBeDefined()
    expect(popRule).not.toMatch(/transform: scale\(/)
  })

  it("adds the two palette tokens of research R8", () => {
    expect(colors.ironDeep).toBe("#1c2129")
    expect(colors.inkDeep).toBe("#0e0b07")
  })

  // Feature 030 Revision 1 (FR-013, FR-026; research R14, R15)
  it("has the hover lift and title glint timings of Revision 1", () => {
    expect(HOVER_LIFT_MS).toBe(150)
    expect(HOVER_LIFT_MS).toBeLessThanOrEqual(200)
    expect(TITLE_GLINT_MS).toBe(4000)
    expect(typeof titleGlintKeyframes).toBe("string")
    expect(titleGlintKeyframes.length).toBeGreaterThan(0)
  })

  it("adds the bronze tokens of research R13", () => {
    expect(colors.bronze).toBe("#5a3d1c")
    expect(colors.bronzeRim).toBe("#8a6a2e")
  })
})
