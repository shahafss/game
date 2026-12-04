// Stage picker carousel numbers and pure motion helpers (feature 042 Revision 1, research R11 and
// its amendments). A leaf module: no Vue, no Emotion, no app imports, so the unit tests pin the
// numbers without mounting anything.
//
// Sign convention: `offsetPx` is the strip's drag offset in px, positive when the finger (or mouse)
// moved right, towards earlier stages; `velocityPxPerMs` has the same sign. A positive offset or
// velocity lowers the stage index. A strip position (`positionPx`) is absolute: 0 is stage 1
// centred and each later stage is one slide step further.

/** Width of one slide as a share of the carousel; the rest shows the neighbours. */
export const STAGE_SLIDE_FRACTION = 0.8

/** Gap between two slides, in rem. */
export const STAGE_SLIDE_GAP_REM = 0.75

/** Scale of the slides beside the centred one. */
export const SIDE_SLIDE_SCALE = 0.85

/** Opacity of the slides beside the centred one. */
export const SIDE_SLIDE_OPACITY = 0.55

/**
 * How far a side slide shifts towards the centred one, in % of its own width: what its scale takes
 * off one side, so its inner edge (and the gap) stays put while it keeps a centred transform origin.
 */
export const SIDE_SLIDE_SHIFT_PERCENT = Math.round((1 - SIDE_SLIDE_SCALE) * 50 * 1000) / 1000

/** The most stages one swipe can move, counted from the stage in view when it started. */
export const MAX_FLING_SLIDES = 10

/** Release speed that moves `MAX_FLING_SLIDES` stages. */
export const FULL_FLING_SPEED_PX_PER_MS = 2.5

/** Below this release speed the strip settles on the nearest slide. */
export const MIN_FLING_SPEED_PX_PER_MS = 0.3

/** Up to this release speed a flick moves one stage. */
export const ONE_STAGE_SPEED_PX_PER_MS = 0.8

/** Pointer travel under this is a tap and moves nothing. */
export const TAP_SLOP_PX = 8

/**
 * Feature 042 Revision 2 (research R12): the part of a held swipe's sideways travel beyond the
 * carousel's left or right edge counts this many times, for the strip and for the release speed.
 */
export const OUTSIDE_DRAG_GAIN = 3

/** Share of the pointer travel the strip follows past the first and the last stage. */
export const RUBBER_BAND = 0.35

/** The release speed is measured over this last part of the drag. */
export const VELOCITY_WINDOW_MS = 100

/** A wheel pan settles, and the vertical wheel sum resets, this long after the last event. */
export const WHEEL_SETTLE_MS = 120

/** Vertical wheel travel that steps one stage. */
export const WHEEL_STEP_PX = 100

const SETTLE_BASE_MS = 220
const SETTLE_PER_SLIDE_MS = 45
const SETTLE_MAX_MS = 700

/** One pointer position (`x`, px) at a time (`t`, ms). */
export interface PointerSample {
  x: number
  t: number
}

export interface FlingInput {
  /** The slide nearest the middle when the drag started. */
  startIndex: number
  /** The strip's offset from `startIndex` at release (see the sign convention above). */
  offsetPx: number
  velocityPxPerMs: number
  slideStepPx: number
  count: number
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

/**
 * The pointer's x with the travel beyond the carousel's edges counted `OUTSIDE_DRAG_GAIN` times:
 * unchanged from `leftPx` to `rightPx` (inclusive), `leftPx - gain * (leftPx - x)` left of it and
 * `rightPx + gain * (x - rightPx)` right of it. Continuous at both edges, so crossing one never
 * jumps the strip; differences between two scaled x values are the scaled travel.
 */
export function scaledDragX(clientX: number, leftPx: number, rightPx: number): number {
  if (clientX < leftPx) return leftPx - OUTSIDE_DRAG_GAIN * (leftPx - clientX)
  if (clientX > rightPx) return rightPx + OUTSIDE_DRAG_GAIN * (clientX - rightPx)
  return clientX
}

/** The distance between the centres of two neighbouring slides, in px. */
export function stageSlideStepPx(containerWidthPx: number, pxPerRem: number): number {
  return containerWidthPx * STAGE_SLIDE_FRACTION + STAGE_SLIDE_GAP_REM * pxPerRem
}

/**
 * The pointer speed in px/ms over the last `VELOCITY_WINDOW_MS` before `nowMs`; 0 when the last
 * sample is older than that (the pointer rested before it was released).
 */
export function releaseVelocity(samples: readonly PointerSample[], nowMs: number): number {
  if (samples.length === 0) return 0
  const lastSample = samples[samples.length - 1]
  if (nowMs - lastSample.t > VELOCITY_WINDOW_MS) return 0
  const windowStartMs = nowMs - VELOCITY_WINDOW_MS
  const firstSample = samples.find((sample) => sample.t >= windowStartMs) ?? lastSample
  const elapsedMs = lastSample.t - firstSample.t
  if (elapsedMs <= 0) return 0
  return (lastSample.x - firstSample.x) / elapsedMs
}

/** The slide nearest to an absolute strip position, clamped to the first and last slide. */
export function nearestIndex(positionPx: number, slideStepPx: number, count: number): number {
  return clamp(Math.round(positionPx / slideStepPx), 0, count - 1)
}

/** How many stages a release at `speedPxPerMs` (at least the minimum) moves by speed alone. */
function flingSlidesForSpeed(speedPxPerMs: number): number {
  if (speedPxPerMs <= ONE_STAGE_SPEED_PX_PER_MS) return 1
  const share =
    (speedPxPerMs - ONE_STAGE_SPEED_PX_PER_MS) /
    (FULL_FLING_SPEED_PX_PER_MS - ONE_STAGE_SPEED_PX_PER_MS)
  return Math.min(MAX_FLING_SLIDES, 1 + Math.round(share * (MAX_FLING_SLIDES - 1)))
}

/**
 * The slide a released drag settles on. Below `MIN_FLING_SPEED_PX_PER_MS` it is the nearest slide.
 * Faster, the strip keeps going in the release direction: one stage up to
 * `ONE_STAGE_SPEED_PX_PER_MS`, then more with the speed up to `MAX_FLING_SLIDES` at
 * `FULL_FLING_SPEED_PX_PER_MS`. After a drag the same way, never less than the slides the drag
 * already reached (a partly shown slide counts, so the strip never turns back against the flick).
 * After a drag the other way, the stages are counted on from the last slide the drag fully passed
 * (research R11 amendment "T020 review"), so a flick back does not overshoot by one. The result is
 * at most `MAX_FLING_SLIDES` from `startIndex` and inside the first and last slide.
 */
export function flingTargetIndex({
  startIndex,
  offsetPx,
  velocityPxPerMs,
  slideStepPx,
  count,
}: FlingInput): number {
  const speedPxPerMs = Math.abs(velocityPxPerMs)
  if (speedPxPerMs < MIN_FLING_SPEED_PX_PER_MS) {
    return nearestIndex(startIndex * slideStepPx - offsetPx, slideStepPx, count)
  }
  // A positive velocity (the finger moving right) lowers the index.
  const direction = velocityPxPerMs > 0 ? -1 : 1
  // The drag in slides, measured in the release direction: negative when the flick went back.
  const draggedSlidesInDirection = (-offsetPx / slideStepPx) * direction
  const flingSlides = flingSlidesForSpeed(speedPxPerMs)
  const slidesMoved =
    draggedSlidesInDirection < 0
      ? Math.floor(draggedSlidesInDirection) + flingSlides
      : Math.max(Math.ceil(draggedSlidesInDirection), flingSlides)
  const clampedSlidesMoved = clamp(slidesMoved, -MAX_FLING_SLIDES, MAX_FLING_SLIDES)
  return clamp(startIndex + direction * clampedSlidesMoved, 0, count - 1)
}

/** How long the strip takes to settle after moving `slidesMoved` slides, in ms. */
export function settleDurationMs(slidesMoved: number): number {
  return Math.min(SETTLE_MAX_MS, SETTLE_BASE_MS + SETTLE_PER_SLIDE_MS * Math.abs(slidesMoved))
}

/** Fast start, gentle stop; `progress` is clamped to 0..1. */
export function easeOutCubic(progress: number): number {
  const clamped = clamp(progress, 0, 1)
  return 1 - (1 - clamped) ** 3
}

/** A position between `minPx` and `maxPx` is unchanged; past either end it moves `RUBBER_BAND` as far. */
export function rubberBand(offsetPx: number, minPx: number, maxPx: number): number {
  if (offsetPx < minPx) return minPx - (minPx - offsetPx) * RUBBER_BAND
  if (offsetPx > maxPx) return maxPx + (offsetPx - maxPx) * RUBBER_BAND
  return offsetPx
}

/**
 * The strip's `translateX` in px that centres slide `index` in a carousel `containerWidthPx` wide.
 * `index` may be fractional while the strip moves.
 */
export function stripTranslatePx(
  index: number,
  containerWidthPx: number,
  pxPerRem: number
): number {
  const slideWidthPx = containerWidthPx * STAGE_SLIDE_FRACTION
  return (
    (containerWidthPx - slideWidthPx) / 2 - index * stageSlideStepPx(containerWidthPx, pxPerRem)
  )
}
