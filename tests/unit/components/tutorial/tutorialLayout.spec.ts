import { describe, expect, it } from "vitest"
import * as tutorialLayout from "@/components/meta/tutorial/tutorialLayout"
import {
  dimPanels,
  holeCorners,
  isTallTarget,
  layoutTutorial,
} from "@/components/meta/tutorial/tutorialLayout"
import type { Box, TutorialLayoutInput } from "@/components/meta/tutorial/tutorialLayout"

// Feature 044 T005 (contracts/tutorial-ui.md U5, research R7): the overlay's layout maths.

const area: Box = { left: 0, top: 0, width: 390, height: 844 }

const areaOf = (box: Box): number => box.width * box.height
const intersects = (a: Box, b: Box): boolean =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height

describe("dimPanels", () => {
  it("returns the whole area as one panel when nothing is lit", () => {
    expect(dimPanels(area, null)).toEqual([area])
  })

  it("returns the area when the lit box is fully outside it", () => {
    expect(dimPanels(area, { left: 500, top: 10, width: 50, height: 50 })).toEqual([area])
  })

  it("gives top, bottom, left, right in that order for a box in the middle", () => {
    const lit: Box = { left: 100, top: 200, width: 150, height: 100 }
    expect(dimPanels(area, lit)).toEqual([
      { left: 0, top: 0, width: 390, height: 200 },
      { left: 0, top: 300, width: 390, height: 544 },
      { left: 0, top: 200, width: 100, height: 100 },
      { left: 250, top: 200, width: 140, height: 100 },
    ])
  })

  it("gives 3 panels for a lit box touching the top edge", () => {
    const panels = dimPanels(area, { left: 50, top: 0, width: 100, height: 48 })
    expect(panels).toHaveLength(3)
  })

  it("gives 2 panels for a lit box in a corner", () => {
    const panels = dimPanels(area, { left: 0, top: 0, width: 100, height: 100 })
    expect(panels).toHaveLength(2)
  })

  it("gives no panel when the lit box covers the whole area", () => {
    expect(dimPanels(area, { ...area })).toEqual([])
  })

  it("clips a lit box that sticks out of the area", () => {
    const panels = dimPanels(area, { left: -20, top: 784, width: 430, height: 100 })
    expect(panels).toEqual([{ left: 0, top: 0, width: 390, height: 784 }])
  })

  it("tiles the area with the lit box: areas add up and no two overlap", () => {
    const lits: Box[] = [
      { left: 100, top: 200, width: 150, height: 100 },
      { left: 0, top: 0, width: 390, height: 48 },
      { left: 0, top: 784, width: 390, height: 60 },
      { left: 300, top: 0, width: 90, height: 90 },
    ]
    for (const lit of lits) {
      const panels = dimPanels(area, lit)
      const all = [...panels, lit]
      const total = all.reduce((sum, box) => sum + areaOf(box), 0)
      expect(total).toBe(areaOf(area))
      for (let first = 0; first < all.length; first++) {
        for (let second = first + 1; second < all.length; second++) {
          expect(intersects(all[first], all[second])).toBe(false)
        }
      }
    }
  })
})

// Revision 1, FR-048: `layoutTutorial` replaces `placeGuide` (its slice 1 tests are removed with it).
describe("placeGuide", () => {
  it("is no longer exported", () => {
    expect(Object.keys(tutorialLayout)).not.toContain("placeGuide")
  })
})

// Feature 044 T025 (contracts/tutorial-ui.md U5a, research R21, R22, R25): the Revision 1 layout.

const SKIP_GAP = 12

const phone = (overrides: Partial<TutorialLayoutInput>): TutorialLayoutInput => ({
  area: { left: 0, top: 0, width: 390, height: 844 },
  safe: { left: 8, top: 0, width: 374, height: 844 },
  barTop: 784,
  lit: null,
  anchor: null,
  avoid: [],
  guide: { width: 360, height: 120 },
  skip: { width: 80, height: 44 },
  gap: SKIP_GAP,
  ...overrides,
})

const smallPhone = (overrides: Partial<TutorialLayoutInput>): TutorialLayoutInput => ({
  area: { left: 0, top: 0, width: 375, height: 667 },
  safe: { left: 8, top: 0, width: 359, height: 667 },
  barTop: 607,
  lit: null,
  anchor: null,
  avoid: [],
  guide: { width: 359, height: 140 },
  skip: { width: 80, height: 44 },
  gap: SKIP_GAP,
  ...overrides,
})

const desktop = (overrides: Partial<TutorialLayoutInput>): TutorialLayoutInput => ({
  area: { left: 0, top: 0, width: 1280, height: 800 },
  safe: { left: 8, top: 0, width: 1264, height: 800 },
  barTop: 740,
  lit: null,
  anchor: null,
  avoid: [],
  guide: { width: 384, height: 120 },
  skip: { width: 80, height: 44 },
  gap: SKIP_GAP,
  ...overrides,
})

const at = (box: Box): { left: number; top: number } => ({ left: box.left, top: box.top })

/**
 * The invariants of every case: guide at the safe left and inside the room (safe top down to one gap above
 * Skip), Skip clear of the guide and of the lit box, the guide clear of the lit box unless nothing fits.
 */
const expectInvariants = (
  input: TutorialLayoutInput,
  layout: ReturnType<typeof layoutTutorial>
) => {
  expect(layout.guide.left).toBe(input.safe.left)
  expect(layout.guide.top).toBeGreaterThanOrEqual(input.safe.top)
  expect(layout.guide.top + layout.guide.height).toBeLessThanOrEqual(layout.skip.top - input.gap)
  expect(intersects(layout.skip, layout.guide)).toBe(false)
  if (layout.lit !== null && layout.fits) expect(intersects(layout.guide, layout.lit)).toBe(false)
  if (layout.lit !== null) expect(intersects(layout.skip, layout.lit)).toBe(false)
}

describe("layoutTutorial Skip spot (rule 1)", () => {
  it("is bottomRight with no lit box", () => {
    const input = phone({})
    const layout = layoutTutorial(input)
    expect(layout.skipSpot).toBe("bottomRight")
    expect(layout.skip).toEqual({ left: 302, top: 728, width: 80, height: 44 })
    expectInvariants(input, layout)
  })

  it("is bottomLeft when bottomRight meets the lit box", () => {
    const input = phone({ lit: { left: 300, top: 700, width: 82, height: 60 } })
    const layout = layoutTutorial(input)
    expect(layout.skipSpot).toBe("bottomLeft")
    expect(at(layout.skip)).toEqual({ left: 8, top: 728 })
    expectInvariants(input, layout)
  })

  it("is aboveLit when both bottom spots meet the lit box, and the guide goes above", () => {
    const input = phone({ lit: { left: 40, top: 690, width: 310, height: 80 } })
    const layout = layoutTutorial(input)
    expect(layout.skipSpot).toBe("aboveLit")
    expect(at(layout.skip)).toEqual({ left: 302, top: 634 })
    expect(layout.side).toBe("above")
    expect(at(layout.guide)).toEqual({ left: 8, top: 502 })
    expect(layout.guide.top + layout.guide.height).toBe(622)
    expectInvariants(input, layout)
  })

  it("falls back to bottomRight and the cap when the clamped aboveLit would meet the lit box", () => {
    const input = phone({ lit: { left: 8, top: 30, width: 374, height: 750 } })
    const layout = layoutTutorial(input)
    expect(layout.skipSpot).toBe("bottomRight")
    expect(layout.side).toBe("cap")
    expect(layout.lit).toEqual({ left: 8, top: 30, width: 374, height: 554 })
    expect(layout.capped).toBe(true)
    expect(at(layout.guide)).toEqual({ left: 8, top: 596 })
    expectInvariants(input, layout)
  })
})

describe("layoutTutorial lit lines (rule 3)", () => {
  it("puts the guide left of a lit box when it fits there", () => {
    const input = desktop({ lit: { left: 490, top: 100, width: 300, height: 400 } })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("left")
    expect(at(layout.guide)).toEqual({ left: 8, top: 100 })
    expect(layout.skip).toEqual({ left: 1192, top: 684, width: 80, height: 44 })
    expect(layout.fits).toBe(true)
    expectInvariants(input, layout)
  })

  it("puts the guide below a lit box near the top", () => {
    const input = phone({ lit: { left: 8, top: 0, width: 374, height: 48 } })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("below")
    expect(at(layout.guide)).toEqual({ left: 8, top: 60 })
    expectInvariants(input, layout)
  })

  it("puts the guide above a lit box low on the screen", () => {
    const input = phone({ lit: { left: 8, top: 560, width: 374, height: 100 } })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("above")
    expect(at(layout.guide)).toEqual({ left: 8, top: 428 })
    expectInvariants(input, layout)
  })

  it("caps a tall lit box: the guide takes the bottom of the room, the top part stays lit", () => {
    const input = phone({ lit: { left: 45, top: 48, width: 300, height: 736 } })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("cap")
    expect(layout.capped).toBe(true)
    expect(layout.lit).toEqual({ left: 45, top: 48, width: 300, height: 536 })
    expect(at(layout.guide)).toEqual({ left: 8, top: 596 })
    expect(layout.skipSpot).toBe("bottomRight")
    expect(layout.fits).toBe(true)
    expectInvariants(input, layout)
  })

  it("keeps the input's lit box and capped false when nothing is cut", () => {
    const lit: Box = { left: 8, top: 560, width: 374, height: 100 }
    const layout = layoutTutorial(phone({ lit }))
    expect(layout.lit).toEqual(lit)
    expect(layout.capped).toBe(false)
    expectInvariants(phone({ lit }), layout)
  })

  it("gives way when nothing fits: Skip stays bottomRight, the lit box is cut above it", () => {
    const input = phone({
      guide: { width: 360, height: 600 },
      lit: { left: 8, top: 560, width: 374, height: 220 },
    })
    const layout = layoutTutorial(input)
    expect(layout.fits).toBe(false)
    expect(layout.skipSpot).toBe("bottomRight")
    expect(layout.skip).toEqual({ left: 302, top: 728, width: 80, height: 44 })
    expect(layout.lit).toEqual({ left: 8, top: 560, width: 374, height: 156 })
    expect(layout.lit && layout.lit.top + layout.lit.height).toBe(716)
    expect(at(layout.guide)).toEqual({ left: 8, top: 116 })
    expectInvariants(input, layout)
  })

  // Review fix: a cut that leaves no height lights nothing.
  it("lights nothing when nothing fits and the lit box starts one gap above Skip", () => {
    const input = phone({
      guide: { width: 360, height: 700 },
      lit: { left: 8, top: 716, width: 374, height: 60 },
    })
    const layout = layoutTutorial(input)
    expect(layout.fits).toBe(false)
    expect(layout.capped).toBe(false)
    expect(layout.skipSpot).toBe("bottomRight")
    expect(layout.skip).toEqual({ left: 302, top: 728, width: 80, height: 44 })
    expect(layout.lit).toBeNull()
    expect(at(layout.guide)).toEqual({ left: 8, top: 16 })
    expectInvariants(input, layout)
  })
})

describe("layoutTutorial unlit lines (rule 4)", () => {
  const counts: Box = { left: 8, top: 0, width: 374, height: 48 }

  it("sits under the counts when no avoid box is in the way", () => {
    const input = phone({ anchor: counts })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("anchor")
    expect(at(layout.guide)).toEqual({ left: 8, top: 60 })
    expect(layout.fits).toBe(true)
    expect(layout.lit).toBeNull()
    expectInvariants(input, layout)
  })

  it("moves above the stage card on a small phone, overlapping the counts", () => {
    const input = smallPhone({
      anchor: { left: 8, top: 0, width: 359, height: 48 },
      avoid: [
        { left: 16, top: 170, width: 343, height: 260 },
        { left: 60, top: 470, width: 255, height: 50 },
      ],
    })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("free")
    expect(at(layout.guide)).toEqual({ left: 8, top: 18 })
    expect(layout.fits).toBe(true)
    expectInvariants(input, layout)
  })

  it("reports fits false when it still meets the stage card", () => {
    const input = smallPhone({
      anchor: { left: 8, top: 0, width: 359, height: 48 },
      avoid: [{ left: 16, top: 120, width: 343, height: 260 }],
    })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("free")
    expect(at(layout.guide)).toEqual({ left: 8, top: 0 })
    expect(layout.fits).toBe(false)
    expectInvariants(input, layout)
  })

  it("stays under the counts on a desktop when it ends left of the stage card", () => {
    const input = desktop({
      anchor: { left: 8, top: 0, width: 400, height: 48 },
      avoid: [{ left: 432, top: 140, width: 416, height: 300 }],
    })
    const layout = layoutTutorial(input)
    expect(layout.side).toBe("anchor")
    expect(at(layout.guide)).toEqual({ left: 8, top: 60 })
    expect(layout.fits).toBe(true)
    expectInvariants(input, layout)
  })

  it("centres on two thirds of the room with no anchor", () => {
    const input = phone({})
    const layout = layoutTutorial(input)
    const roomHeight = 716
    expect(layout.side).toBe("free")
    expect(layout.guide.top + layout.guide.height / 2).toBeCloseTo((roomHeight * 2) / 3, 5)
    expectInvariants(input, layout)
  })
})

describe("holeCorners", () => {
  it("gives the four radius squares at the corners: top left, top right, bottom left, bottom right", () => {
    const lit: Box = { left: 20, top: 30, width: 100, height: 60 }
    expect(holeCorners(lit, 8)).toEqual([
      { left: 20, top: 30, width: 8, height: 8 },
      { left: 112, top: 30, width: 8, height: 8 },
      { left: 20, top: 82, width: 8, height: 8 },
      { left: 112, top: 82, width: 8, height: 8 },
    ])
  })
})

describe("isTallTarget", () => {
  it("is true above the cap's own limit (view 736, guide 120, Skip 44, gap 12)", () => {
    expect(isTallTarget(788, 736, 120, 44, 12)).toBe(true)
    expect(isTallTarget(300, 736, 120, 44, 12)).toBe(false)
    expect(isTallTarget(536, 736, 120, 44, 12)).toBe(false)
    expect(isTallTarget(537, 736, 120, 44, 12)).toBe(true)
  })
})
