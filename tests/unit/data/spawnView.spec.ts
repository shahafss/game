import { describe, it, expect } from "vitest"
import { fitViewInsideWorld } from "@/data/spawnView.rules"
import type { ViewRect } from "@/data/visibleView.rules"

// Feature 020 T008 (research R6; data-model "Spawn view"): the camera view moved back inside the
// field, so the spawn geometry stays what today's camera limits give.

const WORLD_MIN = -1_500
const WORLD_MAX = 1_500
const WIDTH = 800
const HEIGHT = 600

const makeView = (left: number, top: number): ViewRect => ({
  left,
  top,
  right: left + WIDTH,
  bottom: top + HEIGHT,
})

const emptyRect = (): ViewRect => ({ left: 0, top: 0, right: 0, bottom: 0 })

describe("fitViewInsideWorld", () => {
  it("copies a view inside the world unchanged", () => {
    const out = fitViewInsideWorld(makeView(-200, -100), WORLD_MIN, WORLD_MAX, emptyRect())
    expect(out).toEqual(makeView(-200, -100))
  })

  it("moves a view 40 px past the right edge left by 40 and keeps its width", () => {
    const view = makeView(WORLD_MAX - WIDTH + 40, 0)
    const out = fitViewInsideWorld(view, WORLD_MIN, WORLD_MAX, emptyRect())
    expect(out.left).toBe(view.left - 40)
    expect(out.right).toBe(WORLD_MAX)
    expect(out.right - out.left).toBe(WIDTH)
    expect(out.top).toBe(0)
    expect(out.bottom).toBe(HEIGHT)
  })

  it("moves a view 40 px past the left edge right by 40", () => {
    const out = fitViewInsideWorld(makeView(WORLD_MIN - 40, 0), WORLD_MIN, WORLD_MAX, emptyRect())
    expect(out.left).toBe(WORLD_MIN)
    expect(out.right).toBe(WORLD_MIN + WIDTH)
  })

  it("moves a view past the bottom and the top edge on y", () => {
    const below = fitViewInsideWorld(
      makeView(0, WORLD_MAX - HEIGHT + 40),
      WORLD_MIN,
      WORLD_MAX,
      emptyRect()
    )
    expect(below.bottom).toBe(WORLD_MAX)
    expect(below.bottom - below.top).toBe(HEIGHT)
    expect(below.left).toBe(0)

    const above = fitViewInsideWorld(makeView(0, WORLD_MIN - 40), WORLD_MIN, WORLD_MAX, emptyRect())
    expect(above.top).toBe(WORLD_MIN)
    expect(above.bottom).toBe(WORLD_MIN + HEIGHT)
  })

  it("moves a view past a corner on both axes", () => {
    const out = fitViewInsideWorld(
      makeView(WORLD_MAX - WIDTH + 64, WORLD_MAX - HEIGHT + 64),
      WORLD_MIN,
      WORLD_MAX,
      emptyRect()
    )
    expect(out).toEqual({
      left: WORLD_MAX - WIDTH,
      top: WORLD_MAX - HEIGHT,
      right: WORLD_MAX,
      bottom: WORLD_MAX,
    })
  })

  it("centres a view wider than the world on it", () => {
    const wide: ViewRect = { left: -900, top: -100, right: 1_100, bottom: 100 }
    const out = fitViewInsideWorld(wide, -500, 500, emptyRect())
    expect(out.right - out.left).toBe(2_000)
    expect((out.left + out.right) / 2).toBe(0)
    expect(out.top).toBe(-100)
    expect(out.bottom).toBe(100)
  })

  it("writes into `out` and returns it", () => {
    const out = emptyRect()
    const result = fitViewInsideWorld(makeView(10, 20), WORLD_MIN, WORLD_MAX, out)
    expect(result).toBe(out)
    expect(out.left).toBe(10)
  })
})
