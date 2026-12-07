import { describe, expect, it } from "vitest"
import {
  easeOutCubic,
  flingTargetIndex,
  FULL_FLING_SPEED_PX_PER_MS,
  MAX_FLING_SLIDES,
  MIN_FLING_SPEED_PX_PER_MS,
  nearestIndex,
  ONE_STAGE_SPEED_PX_PER_MS,
  OUTSIDE_DRAG_GAIN,
  releaseVelocity,
  RUBBER_BAND,
  rubberBand,
  scaledDragX,
  settleDurationMs,
  SIDE_SLIDE_OPACITY,
  SIDE_SLIDE_SCALE,
  SIDE_SLIDE_SHIFT_PERCENT,
  STAGE_SLIDE_FRACTION,
  STAGE_SLIDE_GAP_REM,
  stageSlideStepPx,
  stripTranslatePx,
  TAP_SLOP_PX,
  VELOCITY_WINDOW_MS,
  WHEEL_SETTLE_MS,
  WHEEL_STEP_PX,
} from "@/components/meta/stageCarouselMotion"

// Feature 042 Revision 1 (research R11 and its amendments, T019): the pure numbers behind the
// stage picker's transform carousel. A positive offset or velocity means the finger moved right
// (towards earlier stages) and lowers the index.

const STAGE_COUNT = 50
const SLIDE_STEP_PX = 300
const PX_PER_REM = 16

const fling = (
  startIndex: number,
  offsetSlides: number,
  velocityPxPerMs: number,
  count = STAGE_COUNT
): number =>
  flingTargetIndex({
    startIndex,
    offsetPx: offsetSlides * SLIDE_STEP_PX,
    velocityPxPerMs,
    slideStepPx: SLIDE_STEP_PX,
    count,
  })

describe("stageCarouselMotion constants", () => {
  it("holds the tuned values of research R11", () => {
    expect(STAGE_SLIDE_FRACTION).toBe(0.8)
    expect(STAGE_SLIDE_GAP_REM).toBe(0.75)
    expect(SIDE_SLIDE_SCALE).toBe(0.85)
    expect(SIDE_SLIDE_OPACITY).toBe(0.55)
    expect(MAX_FLING_SLIDES).toBe(10)
    expect(FULL_FLING_SPEED_PX_PER_MS).toBe(2.5)
    expect(MIN_FLING_SPEED_PX_PER_MS).toBe(0.3)
    expect(ONE_STAGE_SPEED_PX_PER_MS).toBe(0.8)
    expect(TAP_SLOP_PX).toBe(8)
    expect(RUBBER_BAND).toBe(0.35)
    expect(VELOCITY_WINDOW_MS).toBe(100)
    expect(WHEEL_SETTLE_MS).toBe(120)
    expect(WHEEL_STEP_PX).toBe(100)
  })
})

describe("flingTargetIndex", () => {
  it("settles a slow release past half a slide on the next slide", () => {
    expect(fling(4, -0.6, -0.1)).toBe(5)
    expect(fling(4, 0.6, 0.1)).toBe(3)
  })

  it("returns a slow release under half a slide to the start", () => {
    expect(fling(4, -0.4, -0.1)).toBe(4)
    expect(fling(4, 0.4, 0.1)).toBe(4)
  })

  it("stays on the start with zero offset and zero velocity", () => {
    expect(fling(7, 0, 0)).toBe(7)
  })

  it("moves 1, 3 and 10 slides at 0.5, 1.25 and 2.5 px/ms", () => {
    expect(fling(20, -0.2, -0.5)).toBe(21)
    expect(fling(20, -0.2, -1.25)).toBe(23)
    expect(fling(20, -0.2, -2.5)).toBe(30)
  })

  it("moves towards earlier stages for a positive velocity", () => {
    expect(fling(20, 0.2, 0.5)).toBe(19)
    expect(fling(20, 0.2, 1.25)).toBe(17)
    expect(fling(20, 0.2, 2.5)).toBe(10)
  })

  it("moves exactly one stage for a normal flick, from just over the minimum speed", () => {
    expect(fling(20, -0.1, -MIN_FLING_SPEED_PX_PER_MS)).toBe(21)
    expect(fling(20, -0.1, -ONE_STAGE_SPEED_PX_PER_MS)).toBe(21)
  })

  it("moves 2 for a 1.5-slide drag released at 0.5 px/ms", () => {
    expect(fling(20, -1.5, -0.5)).toBe(22)
    expect(fling(20, 1.5, 0.5)).toBe(18)
  })

  it("never turns back against the flick after a drag past a slide", () => {
    expect(fling(20, -1.2, -0.5)).toBe(22)
  })

  // Feature 042 T020a (research R11 amendment "T020 review"): a flick against the drag counts only
  // the slides fully dragged past, so it does not overshoot by one.
  it("lands a flick back against a short drag on the start stage", () => {
    expect(fling(20, -0.6, 0.5)).toBe(20)
    expect(fling(20, 0.6, -0.5)).toBe(20)
  })

  it("lands a flick back against a 1.5-slide drag one stage back from the strip", () => {
    expect(fling(20, -1.5, 0.5)).toBe(21)
    expect(fling(20, 1.5, -0.5)).toBe(19)
  })

  it("adds the speed's extra stages to a flick back against the drag", () => {
    expect(fling(20, -0.6, 2.5)).toBe(11)
  })

  it("still moves 10 above 2.5 px/ms", () => {
    expect(fling(20, -0.2, -4)).toBe(30)
    expect(fling(20, 0.2, 9)).toBe(10)
  })

  it("clamps at stage 1 and stage 50", () => {
    expect(fling(45, -0.2, -2.5)).toBe(STAGE_COUNT - 1)
    expect(fling(3, 0.2, 2.5)).toBe(0)
    expect(fling(0, 0.3, 0.1)).toBe(0)
    expect(fling(STAGE_COUNT - 1, -0.3, -0.1)).toBe(STAGE_COUNT - 1)
  })
})

describe("releaseVelocity", () => {
  it("uses only the samples of the last 100 ms", () => {
    const samples = [
      { x: 0, t: 0 },
      { x: 400, t: 40 },
      { x: 410, t: 100 },
      { x: 420, t: 150 },
      { x: 430, t: 200 },
    ]

    expect(releaseVelocity(samples, 200)).toBeCloseTo(0.2)
  })

  it("keeps the sign of the movement", () => {
    const samples = [
      { x: 300, t: 0 },
      { x: 250, t: 20 },
      { x: 200, t: 40 },
    ]

    expect(releaseVelocity(samples, 40)).toBeCloseTo(-2.5)
  })

  it("is 0 when the pointer rested longer than the window", () => {
    const samples = [
      { x: 0, t: 0 },
      { x: 100, t: 50 },
    ]

    expect(releaseVelocity(samples, 200)).toBe(0)
  })

  it("is 0 with fewer than two samples in the window", () => {
    expect(releaseVelocity([], 0)).toBe(0)
    expect(releaseVelocity([{ x: 100, t: 50 }], 60)).toBe(0)
  })
})

describe("nearestIndex", () => {
  it("rounds an absolute strip position to the nearest slide", () => {
    expect(nearestIndex(0, SLIDE_STEP_PX, STAGE_COUNT)).toBe(0)
    expect(nearestIndex(1.4 * SLIDE_STEP_PX, SLIDE_STEP_PX, STAGE_COUNT)).toBe(1)
    expect(nearestIndex(1.6 * SLIDE_STEP_PX, SLIDE_STEP_PX, STAGE_COUNT)).toBe(2)
  })

  it("clamps to the first and last slide", () => {
    expect(nearestIndex(-2 * SLIDE_STEP_PX, SLIDE_STEP_PX, STAGE_COUNT)).toBe(0)
    expect(nearestIndex(60 * SLIDE_STEP_PX, SLIDE_STEP_PX, STAGE_COUNT)).toBe(STAGE_COUNT - 1)
  })
})

describe("settleDurationMs", () => {
  it("grows 45 ms per slide from 220 ms", () => {
    expect(settleDurationMs(0)).toBe(220)
    expect(settleDurationMs(1)).toBe(265)
    expect(settleDurationMs(10)).toBe(670)
  })

  it("is capped at 700 ms", () => {
    expect(settleDurationMs(11)).toBe(700)
    expect(settleDurationMs(49)).toBe(700)
  })
})

describe("easeOutCubic", () => {
  it("starts at 0, ends at 1 and slows down towards the end", () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875)
    expect(easeOutCubic(0.25) - easeOutCubic(0)).toBeGreaterThan(
      easeOutCubic(1) - easeOutCubic(0.75)
    )
  })

  it("clamps outside 0..1", () => {
    expect(easeOutCubic(-0.5)).toBe(0)
    expect(easeOutCubic(1.5)).toBe(1)
  })
})

describe("rubberBand", () => {
  it("leaves a position between the ends alone", () => {
    expect(rubberBand(500, 0, 1000)).toBe(500)
  })

  it("resists past both ends", () => {
    expect(rubberBand(-100, 0, 1000)).toBeCloseTo(-100 * RUBBER_BAND)
    expect(rubberBand(1100, 0, 1000)).toBeCloseTo(1000 + 100 * RUBBER_BAND)
  })
})

describe("stripTranslatePx", () => {
  const CONTAINER_WIDTH_PX = 390
  const slideWidthPx = CONTAINER_WIDTH_PX * STAGE_SLIDE_FRACTION
  const gapPx = STAGE_SLIDE_GAP_REM * PX_PER_REM

  it("steps one slide width plus the gap per stage", () => {
    expect(stageSlideStepPx(CONTAINER_WIDTH_PX, PX_PER_REM)).toBeCloseTo(slideWidthPx + gapPx)
  })

  it("centres the slide with equal peek on both sides at 390 px", () => {
    const stepPx = stageSlideStepPx(CONTAINER_WIDTH_PX, PX_PER_REM)
    for (const index of [0, 1, 24, 49]) {
      const slideLeftPx = stripTranslatePx(index, CONTAINER_WIDTH_PX, PX_PER_REM) + index * stepPx
      const spaceRightPx = CONTAINER_WIDTH_PX - (slideLeftPx + slideWidthPx)

      expect(slideLeftPx).toBeCloseTo(39)
      expect(spaceRightPx).toBeCloseTo(slideLeftPx)
    }
  })

  // FR-007a: past the gap, at least 1 rem of each neighbour shows (side slides shift towards the
  // centred one by what their scale takes off one side, so their inner edge stays put).
  it("leaves at least 1 rem of each neighbour visible beside the gap", () => {
    const slideLeftPx = stripTranslatePx(0, CONTAINER_WIDTH_PX, PX_PER_REM)

    expect(slideLeftPx - gapPx).toBeGreaterThanOrEqual(PX_PER_REM)
  })

  // Feature 042 T020a: the shift replaces a transform-origin change, so a slide becoming centred
  // grows in place instead of jumping.
  it("shifts a side slide by what its scale takes off one side", () => {
    expect(SIDE_SLIDE_SHIFT_PERCENT).toBe(7.5)
    const shrinkPerSidePx = (slideWidthPx * (1 - SIDE_SLIDE_SCALE)) / 2
    expect((slideWidthPx * SIDE_SLIDE_SHIFT_PERCENT) / 100).toBeCloseTo(shrinkPerSidePx)
  })
})

// Feature 042 Revision 2 (research R12, FR-007e, T024): travel beyond the carousel's edges counts 3x.
describe("scaledDragX", () => {
  const leftPx = 100
  const rightPx = 500

  it("counts travel past an edge three times", () => {
    expect(OUTSIDE_DRAG_GAIN).toBe(3)
    expect(scaledDragX(80, leftPx, rightPx)).toBe(100 - 3 * 20)
    expect(scaledDragX(530, leftPx, rightPx)).toBe(500 + 3 * 30)
  })

  it("leaves x unchanged inside and exactly on the edges", () => {
    expect(scaledDragX(300, leftPx, rightPx)).toBe(300)
    expect(scaledDragX(leftPx, leftPx, rightPx)).toBe(leftPx)
    expect(scaledDragX(rightPx, leftPx, rightPx)).toBe(rightPx)
  })

  it("is continuous across an edge", () => {
    expect(scaledDragX(leftPx - 0.001, leftPx, rightPx)).toBeCloseTo(leftPx, 2)
    expect(scaledDragX(rightPx + 0.001, leftPx, rightPx)).toBeCloseTo(rightPx, 2)
  })
})
