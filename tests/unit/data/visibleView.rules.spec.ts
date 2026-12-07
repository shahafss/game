import { describe, expect, it } from "vitest"
import { isInView } from "@/data/visibleView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

// Feature 043 T009 (FR-019, FR-021, research R7, contracts/rules.md "visibleView.rules.ts"): the
// pure "in view" test the attacks choose their targets with. Edges count as inside.

/** A phone portrait view (390 x 844) centred on a hero at (1500, 1500). */
const PHONE_VIEW: ViewRect = { left: 1_305, top: 1_078, right: 1_695, bottom: 1_922 }

describe("isInView", () => {
  it("is true for a point inside the view", () => {
    expect(isInView(1_500, 1_500, PHONE_VIEW)).toBe(true)
    expect(isInView(1_400, 1_900, PHONE_VIEW)).toBe(true)
  })

  it("counts every edge as inside", () => {
    expect(isInView(1_305, 1_500, PHONE_VIEW)).toBe(true)
    expect(isInView(1_695, 1_500, PHONE_VIEW)).toBe(true)
    expect(isInView(1_500, 1_078, PHONE_VIEW)).toBe(true)
    expect(isInView(1_500, 1_922, PHONE_VIEW)).toBe(true)
  })

  it("counts every corner as inside", () => {
    expect(isInView(1_305, 1_078, PHONE_VIEW)).toBe(true)
    expect(isInView(1_695, 1_078, PHONE_VIEW)).toBe(true)
    expect(isInView(1_305, 1_922, PHONE_VIEW)).toBe(true)
    expect(isInView(1_695, 1_922, PHONE_VIEW)).toBe(true)
  })

  it("is false just past each edge", () => {
    expect(isInView(1_304.99, 1_500, PHONE_VIEW)).toBe(false)
    expect(isInView(1_695.01, 1_500, PHONE_VIEW)).toBe(false)
    expect(isInView(1_500, 1_077.99, PHONE_VIEW)).toBe(false)
    expect(isInView(1_500, 1_922.01, PHONE_VIEW)).toBe(false)
  })

  it("is false just past each corner, on either axis", () => {
    expect(isInView(1_304.99, 1_078, PHONE_VIEW)).toBe(false)
    expect(isInView(1_305, 1_077.99, PHONE_VIEW)).toBe(false)
    expect(isInView(1_695.01, 1_922, PHONE_VIEW)).toBe(false)
    expect(isInView(1_695, 1_922.01, PHONE_VIEW)).toBe(false)
  })

  it("leaves out an enemy 300 px to the side of the hero on a phone, and takes it 20 px inside", () => {
    // SC-007: 300 px to the side is off a 390 px wide view (half width 195)
    expect(isInView(1_800, 1_500, PHONE_VIEW)).toBe(false)
    expect(isInView(1_200, 1_500, PHONE_VIEW)).toBe(false)
    expect(isInView(PHONE_VIEW.right - 20, 1_500, PHONE_VIEW)).toBe(true)
    expect(isInView(PHONE_VIEW.left + 20, 1_500, PHONE_VIEW)).toBe(true)
  })

  it("gives the same answer for the same point and view every time", () => {
    for (let check = 0; check < 3; check++) {
      expect(isInView(1_695, 1_922, PHONE_VIEW)).toBe(true)
      expect(isInView(1_696, 1_922, PHONE_VIEW)).toBe(false)
    }
  })

  it("holds nothing but the point inside a zero-size view", () => {
    const empty: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 }
    expect(isInView(0, 0, empty)).toBe(true)
    expect(isInView(1, 0, empty)).toBe(false)
  })
})
