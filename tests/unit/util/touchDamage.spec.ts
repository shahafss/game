import { describe, it, expect } from "vitest"
import {
  TOUCH_HURT_COOLDOWN_MS,
  createTouchWindowState,
  tryTouchHit,
  tickTouchWindow,
} from "@/game/util/touchDamage"

// Feature 013 FR-023 / SC-008 (research R14): one touch window shared by enemies and bosses.

const DAMAGE = 12

describe("tryTouchHit", () => {
  it("returns the damage and starts a 400 ms window when the window is 0", () => {
    const state = createTouchWindowState()

    expect(tryTouchHit(state, DAMAGE, true, false, false)).toBe(DAMAGE)
    expect(TOUCH_HURT_COOLDOWN_MS).toBe(400)
    expect(state.windowMs).toBe(400)
  })

  it("returns 0 inside the window", () => {
    const state = createTouchWindowState()
    tryTouchHit(state, DAMAGE, true, false, false)

    expect(tryTouchHit(state, DAMAGE, true, false, false)).toBe(0)
  })

  it("returns 0 for a dead enemy and leaves the window alone", () => {
    const state = createTouchWindowState()

    expect(tryTouchHit(state, DAMAGE, false, false, false)).toBe(0)
    expect(state.windowMs).toBe(0)
  })

  it("returns 0 for a frozen enemy and leaves the window alone", () => {
    const state = createTouchWindowState()

    expect(tryTouchHit(state, DAMAGE, true, true, false)).toBe(0)
    expect(state.windowMs).toBe(0)
  })

  it("returns 0 during the victory collection and leaves the window alone", () => {
    const state = createTouchWindowState()

    expect(tryTouchHit(state, DAMAGE, true, false, true)).toBe(0)
    expect(state.windowMs).toBe(0)
  })

  it("shares the window between an enemy touch and a boss touch", () => {
    const state = createTouchWindowState()
    const bossDamage = 40

    expect(tryTouchHit(state, DAMAGE, true, false, false)).toBe(DAMAGE)
    tickTouchWindow(state, 100)
    expect(tryTouchHit(state, bossDamage, true, false, false)).toBe(0)
    tickTouchWindow(state, 300)
    expect(tryTouchHit(state, bossDamage, true, false, false)).toBe(bossDamage)
  })
})

describe("tickTouchWindow", () => {
  it("brings the window down to 0 and never below", () => {
    const state = createTouchWindowState()
    tryTouchHit(state, DAMAGE, true, false, false)

    tickTouchWindow(state, 150)
    expect(state.windowMs).toBe(250)
    tickTouchWindow(state, 1000)
    expect(state.windowMs).toBe(0)
    tickTouchWindow(state, 16)
    expect(state.windowMs).toBe(0)
  })
})
