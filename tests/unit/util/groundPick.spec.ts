import { describe, expect, it } from "vitest"
import { pickGroundDrop } from "@/game/util/groundPick"
import type { PickableDrop } from "@/game/util/groundPick"
import { CLICK_HIT_RADIUS_PX } from "@/data/groundLoot.config"

// Feature 025 T020 (FR-019; research R11): the click picks the nearest live, visible, grounded drop.

const makeDrop = (x: number, y: number, overrides: Partial<PickableDrop> = {}): PickableDrop => ({
  alive: true,
  state: "grounded",
  hasArt: true,
  sprite: { x, y, visible: true },
  ...overrides,
})

describe("pickGroundDrop", () => {
  it("returns the drop whose centre is nearest within the radius", () => {
    const far = makeDrop(10, 0)
    const near = makeDrop(4, 0)
    expect(pickGroundDrop([far, near], 0, 0, CLICK_HIT_RADIUS_PX)).toBe(near)
  })

  it("returns null beyond the radius and accepts a point exactly on it", () => {
    const drop = makeDrop(CLICK_HIT_RADIUS_PX + 0.5, 0)
    expect(pickGroundDrop([drop], 0, 0, CLICK_HIT_RADIUS_PX)).toBeNull()
    const edge = makeDrop(CLICK_HIT_RADIUS_PX, 0)
    expect(pickGroundDrop([edge], 0, 0, CLICK_HIT_RADIUS_PX)).toBe(edge)
  })

  it("returns null for an empty list", () => {
    expect(pickGroundDrop([], 0, 0, CLICK_HIT_RADIUS_PX)).toBeNull()
  })

  it("returns the later drop on equal distances (drawn on top)", () => {
    const earlier = makeDrop(5, 0)
    const later = makeDrop(-5, 0)
    expect(pickGroundDrop([earlier, later], 0, 0, CLICK_HIT_RADIUS_PX)).toBe(later)
  })

  it.each(["spilling", "collected"] as const)("skips a drop in the %s state", (state) => {
    const skipped = makeDrop(0, 0, { state })
    const other = makeDrop(10, 0)
    expect(pickGroundDrop([skipped, other], 0, 0, CLICK_HIT_RADIUS_PX)).toBe(other)
  })

  it("picks a pulled drop (it is still on screen and can be named)", () => {
    const pulled = makeDrop(0, 0, { state: "pulled" })
    expect(pickGroundDrop([pulled], 0, 0, CLICK_HIT_RADIUS_PX)).toBe(pulled)
  })

  it("skips hidden (culled) and dead drops", () => {
    const hidden = makeDrop(0, 0, { sprite: { x: 0, y: 0, visible: false } })
    const dead = makeDrop(0, 0, { alive: false })
    const other = makeDrop(10, 0)
    expect(pickGroundDrop([hidden, dead, other], 0, 0, CLICK_HIT_RADIUS_PX)).toBe(other)
  })

  it("skips a drop with nothing to show, so a tooltip never names stale art", () => {
    const empty = makeDrop(0, 0, { hasArt: false })
    expect(pickGroundDrop([empty], 0, 0, CLICK_HIT_RADIUS_PX)).toBeNull()
  })
})
