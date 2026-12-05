import { computed, defineComponent, onMounted, onUnmounted, ref, type PropType } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useGameState } from "@/composables/useGameState"
import { StageCard } from "@/components/meta/StageCard"
import {
  easeOutCubic,
  flingTargetIndex,
  nearestIndex,
  releaseVelocity,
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
import type { PointerSample } from "@/components/meta/stageCarouselMotion"
import { bestStageTimeFor } from "@/data/bestStageTimes.rules"
import type { StageId } from "@/types/ids"
import { spacing, transition } from "@/styles/tokens"

/** What the stage picker can do with the carousel through its template ref. */
export interface StageCarouselHandle {
  /** Moves `delta` stages on from where the strip is going; nothing past the first or last stage. */
  step(delta: number): void
}

type SlidePlacement = "before" | "centred" | "after"

const DEFAULT_PX_PER_REM = 16

/**
 * The stage browser inside the stage picker (feature 042 Revision 1, research R11): a strip of all
 * stages moved with `translate3d`, the slide in the middle full size with its neighbours peeking,
 * smaller and dimmed. One drag path for touch, pen and mouse with a speed-based fling, a wheel or
 * trackpad pan and the picker's ← / → keys (`step`). It starts at the stage it is given, reports
 * the stage Select would choose and never selects anything; choosing is the picker's Select.
 */
export const StageCarousel = defineComponent({
  name: "StageCarousel",
  props: {
    /** The stage centred on mount. */
    initialStageId: {
      type: String as unknown as PropType<StageId>,
      required: true,
    },
    /**
     * Called on mount and whenever the stage Select would choose changes, for locked and unlocked
     * stages: the slide in the middle while a drag or a wheel pan runs, the settle target from a
     * release, a wheel settle or a step until the strip rests there.
     */
    onViewedStageChange: {
      type: Function as PropType<(stageId: StageId) => void>,
      default: undefined,
    },
  },
  setup(props, { expose }) {
    const stageManager = useStageManager()
    const game = useGameState()
    const stageCount = stageManager.allStages.length
    const initialIndex = Math.max(
      0,
      stageManager.allStages.findIndex((stage) => stage.id === props.initialStageId)
    )

    // The only reactive motion state: the slide nearest the middle, which gets the full-size look
    // and `data-centered`. It changes only when the strip crosses a slide midpoint.
    const centredIndex = ref(initialIndex)
    const viewportRef = ref<HTMLElement | null>(null)
    const stripRef = ref<HTMLElement | null>(null)

    // Per-card values for the render function; recomputed only when the player state changes.
    const cardViews = computed(() =>
      stageManager.allStages.map((stage) => ({
        stage,
        unlocked: stageManager.isStageUnlocked(stage.id),
        bestStageTimeMs: bestStageTimeFor(
          game.state.bestStageTimes,
          stage.id,
          stageManager.shownDifficulty.value
        ),
      }))
    )

    // ─── Layout (measured on mount and on resize) ─────────────────────────────

    let containerWidthPx = 0
    let pxPerRem = DEFAULT_PX_PER_REM
    let slideStepPx = stageSlideStepPx(containerWidthPx, pxPerRem)

    const measure = (): void => {
      const viewport = viewportRef.value
      if (!viewport) return
      containerWidthPx = viewport.clientWidth
      pxPerRem =
        parseFloat(getComputedStyle(document.documentElement).fontSize) || DEFAULT_PX_PER_REM
      slideStepPx = stageSlideStepPx(containerWidthPx, pxPerRem)
    }

    const lastPositionPx = (): number => (stageCount - 1) * slideStepPx

    // ─── Strip position and the reported stage ────────────────────────────────

    // Absolute strip position in px: 0 is stage 1 centred, one slide step per later stage.
    let positionPx = 0
    // While a settle runs, Select names where the strip is going, not the stages it passes.
    let settleTargetIndex: number | null = null
    let reportedIndex: number | null = null
    // The drag in progress (null: none) and where it started
    let dragPointerId: number | null = null
    let dragStartIndex = 0
    let dragStartClientX = 0
    // The carousel's edges, measured on pointerdown: past them the pointer's travel counts 3x.
    let dragLeftPx = 0
    let dragRightPx = 0
    let dragStartScaledX = 0
    let dragStartPositionPx = 0
    let dragPassedSlop = false
    const dragSamples: PointerSample[] = []

    const reportViewed = (index: number): void => {
      if (index === reportedIndex) return
      reportedIndex = index
      props.onViewedStageChange?.(stageManager.allStages[index].id)
    }

    /** The slide nearest the middle of the carousel right now. */
    const middleIndex = (): number => nearestIndex(positionPx, slideStepPx, stageCount)

    // Every frame of a drag, settle or wheel pan comes here. The offset goes straight to the
    // strip's style, never through reactive state.
    const moveStripTo = (nextPositionPx: number): void => {
      positionPx = nextPositionPx
      const strip = stripRef.value
      if (strip) {
        const translatePx = stripTranslatePx(0, containerWidthPx, pxPerRem) - positionPx
        strip.style.transform = `translate3d(${translatePx}px, 0, 0)`
      }
      const indexAtMiddle = middleIndex()
      if (centredIndex.value !== indexAtMiddle) centredIndex.value = indexAtMiddle
      if (settleTargetIndex === null) reportViewed(indexAtMiddle)
    }

    // ─── Settle (rAF, ease-out) ───────────────────────────────────────────────

    let settleFrame: number | null = null

    const stopSettle = (): void => {
      if (settleFrame !== null) cancelAnimationFrame(settleFrame)
      settleFrame = null
      settleTargetIndex = null
    }

    let wheelPanTimer: ReturnType<typeof setTimeout> | null = null

    const stopWheelPan = (): void => {
      if (wheelPanTimer !== null) clearTimeout(wheelPanTimer)
      wheelPanTimer = null
    }

    const settleOn = (targetIndex: number): void => {
      stopSettle()
      stopWheelPan()
      settleTargetIndex = targetIndex
      reportViewed(targetIndex)
      const fromPx = positionPx
      const toPx = targetIndex * slideStepPx
      const finish = (): void => {
        settleFrame = null
        settleTargetIndex = null
        moveStripTo(toPx)
      }
      if (Math.abs(toPx - fromPx) < 0.5) {
        finish()
        return
      }
      const durationMs = settleDurationMs(Math.abs(toPx - fromPx) / slideStepPx)
      const startMs = performance.now()
      const frame = (): void => {
        const progress = (performance.now() - startMs) / durationMs
        if (progress >= 1) {
          finish()
          return
        }
        moveStripTo(fromPx + (toPx - fromPx) * easeOutCubic(progress))
        settleFrame = requestAnimationFrame(frame)
      }
      settleFrame = requestAnimationFrame(frame)
    }

    // ─── Steps (the picker's ← / →, the vertical wheel) ───────────────────────

    /** Moves `delta` stages on from the settle target (or the middle); false at the ends. */
    const stepBy = (delta: number): boolean => {
      if (dragPointerId !== null) return false
      const fromIndex = settleTargetIndex ?? middleIndex()
      const targetIndex = Math.min(stageCount - 1, Math.max(0, fromIndex + delta))
      if (targetIndex === fromIndex) return false
      settleOn(targetIndex)
      return true
    }

    const step = (delta: number): void => {
      stepBy(delta)
    }

    // ─── Drag: one path for touch, pen and mouse ──────────────────────────────

    const handlePointerDown = (event: PointerEvent): void => {
      // Only the first finger or the left mouse button starts a drag.
      if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return
      // A primary pointer cannot go down while it is still down, so a drag record left here is
      // stale (its release never arrived): end it where the strip is and start the new drag.
      if (dragPointerId !== null) endDrag(null)
      // A drag stops a running settle or wheel pan where the strip is and starts from the slide
      // nearest to it; until it moves, Select names that slide.
      stopSettle()
      stopWheelPan()
      reportViewed(middleIndex())
      dragPointerId = event.pointerId
      dragStartIndex = middleIndex()
      dragStartClientX = event.clientX
      const carouselRect = viewportRef.value?.getBoundingClientRect()
      dragLeftPx = carouselRect?.left ?? Number.NEGATIVE_INFINITY
      dragRightPx = carouselRect?.right ?? Number.POSITIVE_INFINITY
      dragStartScaledX = scaledDragX(event.clientX, dragLeftPx, dragRightPx)
      dragStartPositionPx = positionPx
      dragPassedSlop = false
      dragSamples.length = 0
      dragSamples.push({ x: dragStartScaledX, t: performance.now() })
      // Capturing on pointerdown is safe here: the picker's cards have no click targets, so the
      // capture cannot swallow a click. With it, a release outside the carousel still arrives.
      try {
        viewportRef.value?.setPointerCapture(event.pointerId)
      } catch {
        // A synthetic or stale pointer id throws NotFoundError; the other endings still apply.
      }
    }

    const handlePointerMove = (event: PointerEvent): void => {
      if (event.pointerId !== dragPointerId) return
      // A mouse released where no pointerup reached us moves on with no button held (FR-007c).
      if (event.pointerType === "mouse" && event.buttons === 0) {
        endDrag(null)
        return
      }
      const nowMs = performance.now()
      while (dragSamples.length > 0 && nowMs - dragSamples[0].t > VELOCITY_WINDOW_MS) {
        dragSamples.shift()
      }
      const scaledX = scaledDragX(event.clientX, dragLeftPx, dragRightPx)
      dragSamples.push({ x: scaledX, t: nowMs })
      // The tap slop stays on the raw pointer travel; the strip follows the scaled travel.
      const travelPx = scaledX - dragStartScaledX
      if (!dragPassedSlop) {
        if (Math.abs(event.clientX - dragStartClientX) < TAP_SLOP_PX) return
        dragPassedSlop = true
      }
      // 1:1 inside the carousel, 3x past its edges (scaledDragX), with resistance past the first and the last stage.
      moveStripTo(rubberBand(dragStartPositionPx - travelPx, 0, lastPositionPx()))
    }

    /**
     * Ends the drag and settles. `releaseClientX` is the pointerup position; every other ending
     * (no button held, lost capture, context menu, window blur or resize, cancel) settles on the nearest
     * slide, since its last speed is not a throw.
     */
    const endDrag = (releaseClientX: number | null): void => {
      const pointerId = dragPointerId
      if (pointerId === null) return
      dragPointerId = null
      const viewport = viewportRef.value
      try {
        if (viewport?.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId)
      } catch {
        // Already released.
      }
      let velocityPxPerMs = 0
      if (releaseClientX !== null && dragPassedSlop) {
        const nowMs = performance.now()
        dragSamples.push({ x: scaledDragX(releaseClientX, dragLeftPx, dragRightPx), t: nowMs })
        velocityPxPerMs = releaseVelocity(dragSamples, nowMs)
      }
      dragSamples.length = 0
      settleOn(
        flingTargetIndex({
          startIndex: dragStartIndex,
          offsetPx: dragStartIndex * slideStepPx - positionPx,
          velocityPxPerMs,
          slideStepPx,
          count: stageCount,
        })
      )
    }

    const handlePointerUp = (event: PointerEvent): void => {
      if (event.pointerId === dragPointerId) endDrag(event.clientX)
    }

    const handlePointerInterrupt = (event: PointerEvent): void => {
      if (event.pointerId === dragPointerId) endDrag(null)
    }

    // Only the carousel holds the capture; a lost capture of another element is not ours.
    const handleLostPointerCapture = (event: PointerEvent): void => {
      if (event.target !== viewportRef.value) return
      handlePointerInterrupt(event)
    }

    const handleDragAbort = (): void => {
      endDrag(null)
    }

    // ─── Wheel and trackpad ───────────────────────────────────────────────────

    // Unclamped sideways pan position, so the rubber band does not compound per event
    let wheelPanRawPx = 0
    let wheelStepSumPx = 0
    let wheelStepResetTimer: ReturnType<typeof setTimeout> | null = null

    const handleWheel = (event: WheelEvent): void => {
      // A trackpad pinch arrives as a wheel with ctrlKey: leave it to the browser.
      if (event.ctrlKey || dragPointerId !== null) return
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        // Sideways (a trackpad): the strip follows the fingers; no browser history swipe.
        event.preventDefault()
        if (wheelPanTimer === null) {
          stopSettle()
          wheelPanRawPx = positionPx
        } else {
          clearTimeout(wheelPanTimer)
        }
        wheelPanRawPx += event.deltaX
        moveStripTo(rubberBand(wheelPanRawPx, 0, lastPositionPx()))
        wheelPanTimer = setTimeout(() => {
          wheelPanTimer = null
          settleOn(middleIndex())
        }, WHEEL_SETTLE_MS)
        return
      }
      // Up or down (a mouse wheel): one stage per WHEEL_STEP_PX; the sum resets when the wheel rests.
      wheelStepSumPx += event.deltaY
      if (wheelStepResetTimer !== null) clearTimeout(wheelStepResetTimer)
      wheelStepResetTimer = setTimeout(() => {
        wheelStepResetTimer = null
        wheelStepSumPx = 0
      }, WHEEL_SETTLE_MS)
      const steps = Math.trunc(wheelStepSumPx / WHEEL_STEP_PX)
      if (steps === 0) return
      wheelStepSumPx -= steps * WHEEL_STEP_PX
      // Only a wheel that moved the strip keeps the page from scrolling.
      if (stepBy(steps)) event.preventDefault()
    }

    // ─── Resize ───────────────────────────────────────────────────────────────

    const handleResize = (): void => {
      const viewport = viewportRef.value
      if (!viewport || viewport.clientWidth === containerWidthPx) return
      // The old pixel offsets no longer fit: end a drag and re-centre on the slide it was going to.
      endDrag(null)
      const restingIndex = settleTargetIndex ?? middleIndex()
      stopSettle()
      stopWheelPan()
      measure()
      moveStripTo(restingIndex * slideStepPx)
    }

    // ─── Lifetime ─────────────────────────────────────────────────────────────

    let resizeObserver: ResizeObserver | null = null
    let wheelTarget: HTMLElement | null = null

    // Reports the first stage on mount. The carousel does not follow the selected stage afterwards
    // (an open picker stays where the player is).
    onMounted(() => {
      measure()
      moveStripTo(initialIndex * slideStepPx)
      const viewport = viewportRef.value
      if (!viewport) return
      // Not passive: a sideways or stepping wheel must be able to call preventDefault.
      wheelTarget = viewport
      wheelTarget.addEventListener("wheel", handleWheel, { passive: false })
      window.addEventListener("blur", handleDragAbort)
      // The edges are measured on pointerdown; a window resize can move the centred carousel
      // without resizing it (no ResizeObserver event), so it ends a running drag too.
      window.addEventListener("resize", handleDragAbort)
      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(handleResize)
        resizeObserver.observe(viewport)
      }
    })

    onUnmounted(() => {
      dragPointerId = null
      stopSettle()
      stopWheelPan()
      if (wheelStepResetTimer !== null) clearTimeout(wheelStepResetTimer)
      wheelStepResetTimer = null
      wheelTarget?.removeEventListener("wheel", handleWheel)
      wheelTarget = null
      window.removeEventListener("blur", handleDragAbort)
      window.removeEventListener("resize", handleDragAbort)
      resizeObserver?.disconnect()
      resizeObserver = null
    })

    expose({ step } satisfies StageCarouselHandle)

    return () => {
      const centred = centredIndex.value

      return (
        <div
          ref={viewportRef}
          class={viewportStyle}
          data-component="stage-carousel"
          onPointerdown={handlePointerDown}
          onPointermove={handlePointerMove}
          onPointerup={handlePointerUp}
          onPointercancel={handlePointerInterrupt}
          onLostpointercapture={handleLostPointerCapture}
          onContextmenu={handleDragAbort}
        >
          <div ref={stripRef} class={stripStyle} data-component="stage-track">
            {cardViews.value.map((card, index) => {
              const placement: SlidePlacement =
                index === centred ? "centred" : index < centred ? "before" : "after"
              return (
                <div
                  key={card.stage.id}
                  class={slideStyles[placement]}
                  data-component="stage-slide"
                  data-card-index={index}
                  data-centered={index === centred ? "true" : "false"}
                >
                  <StageCard
                    stage={card.stage}
                    unlocked={card.unlocked}
                    showDifficulty={false}
                    bestStageTimeMs={card.bestStageTimeMs}
                  />
                </div>
              )
            })}
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

// pan-y: vertical drags still scroll the picker; sideways drags move the strip. The vertical
// padding leaves room for the centred card's glow inside the clip.
const viewportStyle = css({
  position: "relative",
  overflow: "hidden",
  width: "100%",
  padding: `${spacing.sm} 0`,
  boxSizing: "border-box",
  touchAction: "pan-y",
  userSelect: "none",
  cursor: "grab",
})

// The strip's transform is written per frame by the drag, settle and wheel code.
const stripStyle = css({
  display: "flex",
  alignItems: "center",
  gap: `${STAGE_SLIDE_GAP_REM}rem`,
  width: "100%",
  willChange: "transform",
})

// Side slides shrink around their middle and shift towards the centred one by what the scale takes
// off one side, so the gap stays as wide and the neighbours keep their peek (FR-007a). The origin
// never changes, so a slide becoming centred grows in place instead of jumping (T020a).
const SLIDE_TRANSFORMS: Record<SlidePlacement, string> = {
  before: `translate3d(${SIDE_SLIDE_SHIFT_PERCENT}%, 0, 0) scale(${SIDE_SLIDE_SCALE})`,
  centred: "translate3d(0, 0, 0) scale(1)",
  after: `translate3d(-${SIDE_SLIDE_SHIFT_PERCENT}%, 0, 0) scale(${SIDE_SLIDE_SCALE})`,
}

const slideStyle = (placement: SlidePlacement): string =>
  css({
    flexShrink: 0,
    width: `${STAGE_SLIDE_FRACTION * 100}%`,
    boxSizing: "border-box",
    transform: SLIDE_TRANSFORMS[placement],
    opacity: placement === "centred" ? 1 : SIDE_SLIDE_OPACITY,
    transition: `transform ${transition.base}, opacity ${transition.base}`,
  })

const slideStyles: Record<SlidePlacement, string> = {
  before: slideStyle("before"),
  centred: slideStyle("centred"),
  after: slideStyle("after"),
}
