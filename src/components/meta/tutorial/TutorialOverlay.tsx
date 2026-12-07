import { computed, defineComponent, nextTick, onUnmounted, ref, watch } from "vue"
import { css, cx, keyframes } from "@emotion/css"
import { GuideBubble } from "@/components/meta/tutorial/GuideBubble"
import {
  dimPanels,
  holeCorners,
  isTallTarget,
  layoutTutorial,
} from "@/components/meta/tutorial/tutorialLayout"
import type { Box, TutorialLayout } from "@/components/meta/tutorial/tutorialLayout"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { useTutorial } from "@/composables/useTutorial"
import { ConfirmDialog } from "@/components/meta/ConfirmDialog"
import { TUTORIAL_LABELS } from "@/data/tutorial.config"
import { colors, fontSize, radius, spacing, zIndex } from "@/styles/tokens"

/** Space between the guide block, Skip, the tab bar and the lit thing, in px (contract U5a). */
const GUIDE_GAP_PX = 12
/** A lit box at least this much shorter than its element counts as cut (sub-pixel rounding does not). */
const CUT_TOLERANCE_PX = 0.5
/** The dim panels' colour; the corner fillers use it too. */
const DIM_COLOR = "rgba(0,0,0,0.6)"
const EMPTY_BOX: Box = { left: 0, top: 0, width: 0, height: 0 }

interface Size {
  width: number
  height: number
}
const EMPTY_SIZE: Size = { width: 0, height: 0 }

/** `box` cut to `area`, or null when nothing of it is left. */
const clipBox = (area: Box, box: Box): Box | null => {
  const left = Math.max(box.left, area.left)
  const top = Math.max(box.top, area.top)
  const right = Math.min(box.left + box.width, area.left + area.width)
  const bottom = Math.min(box.top + box.height, area.top + area.height)
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null
}

/** The highlight's corner radius (`radius.lg`) in px, from the root font size. */
const cornerRadiusPx = (): number => {
  const rootFontPx = parseFloat(getComputedStyle(document.documentElement).fontSize)
  return parseFloat(radius.lg) * (Number.isFinite(rootFontPx) && rootFontPx > 0 ? rootFontPx : 16)
}

const hasArea = (box: Box): boolean => box.width > 0 && box.height > 0

/**
 * True when `box` ends above `reference`'s bottom edge by at least the cut tolerance. A lit box is
 * always the target's top part, so only its bottom edge says whether it was cut.
 */
const endsAbove = (box: Box, reference: Box): boolean =>
  reference.top + reference.height - (box.top + box.height) >= CUT_TOLERANCE_PX

/** An element's box in the overlay's coordinates. */
const boxInRoot = (rootRect: DOMRect, element: Element): Box => {
  const rect = element.getBoundingClientRect()
  return {
    left: rect.left - rootRect.left,
    top: rect.top - rootRect.top,
    width: rect.width,
    height: rect.height,
  }
}

/** The element's box in the overlay's coordinates, or null when it is missing or has no area. */
const visibleBoxOf = (rootRect: DOMRect, selector: string): Box | null => {
  const element = document.querySelector(selector)
  if (element === null) return null
  const box = boxInRoot(rootRect, element)
  return hasArea(box) ? box : null
}

const sizeOf = (element: Element | null): Size => {
  if (element === null) return EMPTY_SIZE
  const rect = element.getBoundingClientRect()
  return { width: rect.width, height: rect.height }
}

/** Content at most this much taller than its box is rounding, not something to scroll (U5a). */
const SCROLL_EXCESS_TOLERANCE_PX = 1

/**
 * The nearest ancestor that scrolls vertically (contract U5a "Measuring"): computed `overflow-y`
 * `auto` or `scroll` and content more than 1 px taller than its box. A row that only scrolls
 * sideways computes `overflow-y: auto` too, and the size check skips it, also when rounding makes
 * its content 1 px taller than its box.
 */
const findVerticalScroller = (element: Element): HTMLElement | null => {
  for (let ancestor = element.parentElement; ancestor !== null; ancestor = ancestor.parentElement) {
    const overflowY = getComputedStyle(ancestor).overflowY
    const scrolls = overflowY === "auto" || overflowY === "scroll"
    const excess = ancestor.scrollHeight - ancestor.clientHeight
    if (scrolls && excess > SCROLL_EXCESS_TOLERANCE_PX) return ancestor
  }
  return null
}

/**
 * `scrollIntoView({ block: "nearest" })` can leave a short target's bottom a few pixels below its
 * scroller's visible area (the Blacksmith anvil at 390 x 844 ends 2 px low although the scroller can
 * scroll further). This scrolls the nearest vertical scroller by what is still hidden at the bottom,
 * rounded up, but never so far that the target's top goes above the scroller's top (a target taller
 * than its scroller keeps its top in view).
 */
const revealBottomInScroller = (element: Element): void => {
  const scroller = findVerticalScroller(element)
  if (scroller === null) return
  const scrollerBox = scroller.getBoundingClientRect()
  const scrollerTop = scrollerBox.top + scroller.clientTop
  const scrollerBottom = scrollerTop + scroller.clientHeight
  const elementBox = element.getBoundingClientRect()
  const hiddenBelow = elementBox.bottom - scrollerBottom
  const roomAbove = elementBox.top - scrollerTop
  const scrollBy = Math.min(hiddenBelow, Math.max(0, roomAbove))
  if (scrollBy > 0) scroller.scrollTop += Math.ceil(scrollBy)
}

const boxStyle = (box: Box) => ({
  left: `${box.left}px`,
  top: `${box.top}px`,
  width: `${box.width}px`,
  height: `${box.height}px`,
})

const translateStyle = (box: Box) => `translate3d(${box.left}px, ${box.top}px, 0)`

/**
 * The new-player guide's overlay (feature 044, contracts/tutorial-ui.md U1 to U5, Revision 1 U3a,
 * U4a, U5a): a dark layer over the lobby with the guide block and the Skip button on it, both placed
 * by `layoutTutorial` (the guide at the safe box's left edge, Skip in a free corner). It renders
 * nothing while the tutorial is not showing. The root never takes input itself
 * (`pointer-events: none`); the panels and the guide block do, and their clicks bubble to the root's
 * handler, which counts them as taps. Skip's click never does.
 */
export const TutorialOverlay = defineComponent({
  name: "TutorialOverlay",
  setup() {
    const tutorial = useTutorial()
    const playerActions = usePlayerActions()

    const rootRef = ref<HTMLElement | null>(null)
    const probeRef = ref<HTMLElement | null>(null)
    const guideRef = ref<HTMLElement | null>(null)
    const skipRef = ref<HTMLElement | null>(null)
    const dialogRef = ref<HTMLElement | null>(null)

    /** The overlay's own box at origin 0,0 (the coordinates every box below is in). */
    const area = ref<Box>(EMPTY_BOX)
    /** The area inside the screen's safe insets and a gutter, where the guide and Skip may go. */
    const safe = ref<Box>(EMPTY_BOX)
    /** The tab bar's top edge (the safe box's bottom when there is no visible tab bar). */
    const barTop = ref(0)
    const guideSize = ref<Size>(EMPTY_SIZE)
    const skipSize = ref<Size>(EMPTY_SIZE)
    /** The gold and diamond counts and the boxes to keep clear, read on lines with nothing lit. */
    const anchor = ref<Box | null>(null)
    const avoid = ref<Box[]>([])
    /** The guide slot and Skip stay hidden until the first measure after the overlay shows. */
    const measured = ref(false)

    /**
     * The lit target's box in the overlay's coordinates, cut to the overlay and, for targets inside
     * the view area, to that area; null when there is no target or its element has no visible box.
     */
    const targetBox = ref<Box | null>(null)
    /** True when that cut moved the box's bottom edge above its element's (its bottom out of view). */
    const targetCut = ref(false)
    /** The target that is actually lit; `data-target` reports it, so it agrees with the panels. */
    const litTarget = ref<string | null>(null)
    /** The `data-tutorial-block` elements' boxes, measured while something is lit. */
    const blockBoxes = ref<Box[]>([])
    /** The highlight's corner radius in px, read when measuring (not on every render). */
    const cornerRadius = ref(0)
    /** The lit element, for the key rule and the observer (not reactive on purpose). */
    let litElement: Element | null = null

    const layout = computed<TutorialLayout>(() =>
      layoutTutorial({
        area: area.value,
        safe: safe.value,
        barTop: barTop.value,
        lit: targetBox.value,
        anchor: anchor.value,
        avoid: avoid.value,
        guide: guideSize.value,
        skip: skipSize.value,
        gap: GUIDE_GAP_PX,
      })
    )
    /** What is lit: the target's box, or its top part when the layout caps or cuts it. */
    const lit = computed<Box | null>(() => layout.value.lit)
    const panels = computed<Box[]>(() => dimPanels(area.value, lit.value))
    /** Where each `data-tutorial-block` element meets the lit box. */
    const blocks = computed<Box[]>(() => {
      const litBox = lit.value
      if (litBox === null) return []
      return blockBoxes.value.flatMap((box) => clipBox(litBox, box) ?? [])
    })
    /**
     * The lit box is only the target's top part: cut by the layout's cap, by the view's edge, or by the
     * layout's nothing-fits cut (which keeps the layout's `capped` false, so the final highlight box is
     * compared with the measured box too).
     */
    const capped = computed<boolean>(() => {
      const litHighlight = lit.value
      const measuredBox = targetBox.value
      return (
        layout.value.capped ||
        targetCut.value ||
        (litHighlight !== null && measuredBox !== null && endsAbove(litHighlight, measuredBox))
      )
    })

    const findTargetElement = (): Element | null => {
      const target = tutorial.line.value?.target ?? null
      if (target === null) return null
      return document.querySelector(`[data-tutorial-target="${target}"]`)
    }

    const measureTarget = (
      rootRect: DOMRect,
      areaBox: Box,
      element: Element | null
    ): { box: Box | null; cut: boolean } => {
      if (element === null) return { box: null, cut: false }
      const elementBox = boxInRoot(rootRect, element)
      let box = clipBox(areaBox, elementBox)
      const viewport = element.closest("[data-tutorial-viewport]")
      if (box !== null && viewport !== null) box = clipBox(boxInRoot(rootRect, viewport), box)
      const cut = box !== null && endsAbove(box, elementBox)
      return { box, cut }
    }

    const measure = (): void => {
      const root = rootRef.value
      if (root === null) return
      const rootRect = root.getBoundingClientRect()
      const areaBox: Box = { left: 0, top: 0, width: rootRect.width, height: rootRect.height }
      area.value = areaBox
      const probe = probeRef.value
      const safeBox = probe === null ? areaBox : boxInRoot(rootRect, probe)
      // The guide slot's max-width follows the safe box's width, so its size is only right once it
      // has been rendered at the new width.
      const safeWidthChanged = safeBox.width !== safe.value.width
      safe.value = safeBox
      const tabBar = visibleBoxOf(rootRect, '[data-tutorial-target="tabs"]')
      barTop.value = tabBar === null ? safeBox.top + safeBox.height : tabBar.top
      guideSize.value = sizeOf(guideRef.value)
      skipSize.value = sizeOf(skipRef.value)
      cornerRadius.value = cornerRadiusPx()

      const element = findTargetElement()
      const target = measureTarget(rootRect, areaBox, element)
      // A target with no visible box counts as not lit.
      litElement = target.box === null ? null : element
      targetBox.value = target.box
      targetCut.value = target.cut
      litTarget.value = target.box === null ? null : (tutorial.line.value?.target ?? null)
      if (target.box === null) {
        anchor.value = visibleBoxOf(rootRect, '[data-tutorial-target="currencies"]')
        avoid.value = Array.from(document.querySelectorAll("[data-tutorial-avoid]"))
          .map((avoided) => boxInRoot(rootRect, avoided))
          .filter(hasArea)
        blockBoxes.value = []
      } else {
        anchor.value = null
        avoid.value = []
        blockBoxes.value = Array.from(document.querySelectorAll("[data-tutorial-block]")).map(
          (block) => boxInRoot(rootRect, block)
        )
      }
      observeLitElement()

      if (safeWidthChanged) {
        void nextTick(() => {
          if (tutorial.shown.value) measure()
        })
      } else {
        measured.value = true
      }
    }

    /** One measure per animation frame, however many events ask for it. */
    let pendingFrame: number | null = null
    const scheduleMeasure = (): void => {
      if (pendingFrame !== null) return
      pendingFrame = window.requestAnimationFrame(() => {
        pendingFrame = null
        measure()
      })
    }

    /** One more measure on the frame after a line's first one (a newly opened tab may still settle). */
    let settleFrame: number | null = null
    const scheduleSettleMeasure = (): void => {
      if (settleFrame !== null) return
      settleFrame = window.requestAnimationFrame(() => {
        settleFrame = null
        measure()
      })
    }

    const cancelPendingFrames = (): void => {
      if (pendingFrame !== null) window.cancelAnimationFrame(pendingFrame)
      if (settleFrame !== null) window.cancelAnimationFrame(settleFrame)
      pendingFrame = null
      settleFrame = null
    }

    /**
     * Brings a new line's target into view (contract U5a "Measuring"). A target too tall to show with
     * the guide under it gets its top at the top of its vertical scroller (by `scrollTop`; never
     * `scrollIntoView({ block: "start" })`, which also scrolls `overflow: hidden` ancestors); with no
     * such scroller it stays as it is. Any other target is scrolled into view as in slice 1.
     */
    const bringIntoView = (element: Element): void => {
      const height = element.getBoundingClientRect().height
      const view = element.closest("[data-tutorial-viewport]") ?? rootRef.value
      const viewHeight = view === null ? window.innerHeight : view.getBoundingClientRect().height
      const tall = isTallTarget(
        height,
        viewHeight,
        sizeOf(guideRef.value).height,
        sizeOf(skipRef.value).height,
        GUIDE_GAP_PX
      )
      if (!tall) {
        if (typeof element.scrollIntoView === "function") {
          element.scrollIntoView({ block: "nearest" })
        }
        revealBottomInScroller(element)
        return
      }
      const scroller = findVerticalScroller(element)
      if (scroller === null) return
      const scrollerTop = scroller.getBoundingClientRect().top + scroller.clientTop
      scroller.scrollTop += element.getBoundingClientRect().top - scrollerTop
    }

    /** Brings the line's target into view, then measures, and once more on the next frame. */
    const bringIntoViewAndMeasure = (): void => {
      // The lit element is found again here, after the line settled (not right after `next()`).
      const element = findTargetElement()
      if (element !== null) bringIntoView(element)
      measure()
      scheduleSettleMeasure()
    }

    /**
     * A new line or target: bring the target into view, then measure once it is rendered. Before the
     * first measure after the overlay shows, the guide slot's max-width (the safe box's width) is not
     * known yet, so the guide is squeezed and its height would make almost any target look tall:
     * measure first, and bring the target into view on the next tick, when the slot has its width.
     */
    const refreshAfterRender = (): void => {
      void nextTick(() => {
        // Hidden: nothing to scroll or measure; the `shown` watcher refreshes when it shows.
        if (!tutorial.shown.value) return
        if (measured.value) {
          bringIntoViewAndMeasure()
          return
        }
        measure()
        void nextTick(() => {
          if (tutorial.shown.value) bringIntoViewAndMeasure()
        })
      })
    }

    // ── Input ──

    const onRootClick = (): void => {
      tutorial.tap()
    }

    // Skip is not a tap: its click stops here and opens the question (contract U3a).
    const onSkipClick = (event: MouseEvent): void => {
      event.stopPropagation()
      tutorial.openSkipQuestion()
    }

    const isInside = (container: HTMLElement | null, target: EventTarget | null): boolean =>
      target instanceof Node && container !== null && container.contains(target)

    // On an interactive line the lit element is the player's to use, keys included.
    const isInsideUsableLitElement = (target: EventTarget | null): boolean =>
      tutorial.line.value?.interactive === true &&
      target instanceof Node &&
      litElement !== null &&
      litElement.contains(target)

    // While the skip question is open only its own controls take keys; the rest is cancelled.
    const keyBelongsToControl = (target: EventTarget | null): boolean =>
      tutorial.skipQuestionOpen.value
        ? isInside(dialogRef.value, target)
        : isInside(guideRef.value, target) ||
          isInside(skipRef.value, target) ||
          isInsideUsableLitElement(target)

    // Enter and Space count as a click, unless they are meant for the guide block's controls or Skip.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Enter" && event.key !== " ") return
      if (event.repeat) return
      if (keyBelongsToControl(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      tutorial.tap()
    }

    // Some browsers click a focused button on Space's keyup even when its keydown was cancelled.
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== " ") return
      if (keyBelongsToControl(event.target)) return
      event.preventDefault()
      event.stopPropagation()
    }

    const onWindowChange = (): void => {
      scheduleMeasure()
    }

    // ── Listeners and observers (only while the overlay shows) ──

    let listening = false
    let resizeObserver: ResizeObserver | null = null

    const startListening = (): void => {
      if (listening) return
      listening = true
      window.addEventListener("keydown", onKeyDown, true)
      window.addEventListener("keyup", onKeyUp, true)
      window.addEventListener("resize", onWindowChange)
      window.addEventListener("scroll", onWindowChange, { capture: true, passive: true })
    }

    const stopListening = (): void => {
      if (!listening) return
      listening = false
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
      window.removeEventListener("resize", onWindowChange)
      window.removeEventListener("scroll", onWindowChange, true)
    }

    let observedElement: Element | null = null

    const stopObserving = (): void => {
      resizeObserver?.disconnect()
      resizeObserver = null
      observedElement = null
    }

    // Keeps the observer on the current lit element (it changes with the line).
    function observeLitElement(): void {
      if (resizeObserver === null || observedElement === litElement) return
      if (observedElement !== null) resizeObserver.unobserve(observedElement)
      if (litElement !== null) resizeObserver.observe(litElement)
      observedElement = litElement
    }

    // happy-dom may not provide ResizeObserver
    const startObserving = (): void => {
      stopObserving()
      if (typeof ResizeObserver === "undefined") return
      resizeObserver = new ResizeObserver(() => scheduleMeasure())
      for (const element of [rootRef.value, guideRef.value, skipRef.value]) {
        if (element !== null) resizeObserver.observe(element)
      }
      observeLitElement()
    }

    watch(
      tutorial.shown,
      (isShown) => {
        if (isShown) {
          startListening()
          // Brings the target into view and measures, also when it shows again on the same line.
          refreshAfterRender()
          void nextTick(() => {
            if (!tutorial.shown.value) return
            startObserving()
          })
        } else {
          stopListening()
          stopObserving()
          cancelPendingFrames()
          litElement = null
          measured.value = false
          targetBox.value = null
          targetCut.value = false
          litTarget.value = null
          blockBoxes.value = []
        }
      },
      { immediate: true }
    )
    watch(() => tutorial.line.value?.id, refreshAfterRender)

    // The question opens with focus on "No", so the keyboard stays inside it; when it closes the
    // focus goes back to Skip (if the guide is still there).
    watch(tutorial.skipQuestionOpen, (open) => {
      void nextTick(() => {
        if (open) {
          dialogRef.value?.querySelector<HTMLElement>('[data-testid="confirm-cancel"]')?.focus()
        } else {
          skipRef.value?.focus()
        }
      })
    })

    onUnmounted(() => {
      stopListening()
      stopObserving()
      cancelPendingFrames()
    })

    return () => {
      const current = tutorial.line.value
      if (!tutorial.shown.value || current === null) return null
      const placed = layout.value
      const litBox = lit.value
      const hiddenUntilMeasured = measured.value ? undefined : unmeasuredStyle
      return (
        <div
          ref={rootRef}
          class={rootStyle}
          data-testid="tutorial-overlay"
          data-phase={tutorial.phase.value}
          data-target={litBox === null ? "none" : (litTarget.value ?? "none")}
          onClick={onRootClick}
        >
          {litBox !== null && (
            <div
              class={highlightStyle}
              data-testid="tutorial-highlight"
              data-capped={String(capped.value)}
              style={boxStyle(litBox)}
            />
          )}
          <div class={fadeLayerStyle} data-testid="tutorial-fade-layer">
            {panels.value.map((panel, index) => (
              <div
                key={index}
                class={dimStyle}
                data-testid="tutorial-dim"
                style={boxStyle(panel)}
              />
            ))}
            {litBox !== null && !current.interactive && (
              <div
                class={coverStyle}
                data-testid="tutorial-target-cover"
                style={boxStyle(litBox)}
              />
            )}
            {blocks.value.map((block, index) => (
              <div
                key={`block-${index}`}
                class={dimStyle}
                data-testid="tutorial-block"
                style={boxStyle(block)}
              />
            ))}
            {litBox !== null &&
              holeCorners(litBox, cornerRadius.value).map((corner, index) => (
                <div
                  key={`corner-${index}`}
                  class={cornerStyles[index]}
                  data-testid="tutorial-corner"
                  style={boxStyle(corner)}
                />
              ))}
            <div
              ref={probeRef}
              class={probeStyle}
              data-testid="tutorial-safe-area"
              aria-hidden="true"
            />
            <div
              ref={guideRef}
              class={cx(guideSlotStyle, hiddenUntilMeasured)}
              data-testid="tutorial-guide-slot"
              data-side={placed.side}
              data-fits={String(placed.fits)}
              style={{
                transform: translateStyle(placed.guide),
                maxWidth: `min(24rem, ${safe.value.width}px)`,
              }}
            >
              <GuideBubble
                line={current}
                revealAll={tutorial.revealAll.value}
                lineDone={tutorial.lineDone.value}
                readyDisabled={playerActions.isPending("hero")}
                onDone={() => tutorial.markLineDone()}
                onReady={() => tutorial.ready()}
              />
            </div>
            <button
              ref={skipRef}
              type="button"
              class={cx(skipButtonStyle, hiddenUntilMeasured)}
              data-testid="tutorial-skip"
              data-spot={placed.skipSpot}
              style={{ transform: translateStyle(placed.skip) }}
              onClick={onSkipClick}
            >
              {TUTORIAL_LABELS.skip}
            </button>
            {tutorial.skipQuestionOpen.value && (
              <div
                ref={dialogRef}
                class={dialogLayerStyle}
                onClick={(event: MouseEvent) => event.stopPropagation()}
              >
                <ConfirmDialog
                  message={TUTORIAL_LABELS.skipQuestion}
                  acceptLabel={TUTORIAL_LABELS.skipYes}
                  cancelLabel={TUTORIAL_LABELS.skipNo}
                  onAccept={() => tutorial.confirmSkip()}
                  onCancel={() => tutorial.cancelSkip()}
                />
              </div>
            )}
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const fadeInAnimation = keyframes({ from: { opacity: 0 }, to: { opacity: 1 } })

// The fade-in is on a wrapper layer, not on the root: an ancestor with opacity below 1 would be
// the highlight's Backdrop Root, so its backdrop filter would brighten nothing until the fade ended.
// The highlight is not faded: its brightening shows at once while the dim fades in on the first
// show. That is accepted.
// One wrapper layer holds everything but the highlight, so a panel or corner that mounts on a line
// change does not fade again: only the overlay's first show fades.
const fadeLayerStyle = css({
  position: "absolute",
  inset: 0,
  pointerEvents: "none",
  animation: `${fadeInAnimation} 250ms ease-out`,
  "@media (prefers-reduced-motion: reduce)": { animation: "none" },
})

const rootStyle = css({
  position: "absolute",
  inset: 0,
  zIndex: zIndex.tutorial,
  pointerEvents: "none",
})

const dimStyle = css({
  position: "absolute",
  background: DIM_COLOR,
  pointerEvents: "auto",
})

const coverStyle = css({
  position: "absolute",
  background: "transparent",
  pointerEvents: "auto",
})

// The lit area is brightened by a static backdrop filter: no border, glow or animation (FR-051).
const highlightStyle = css({
  position: "absolute",
  borderRadius: radius.lg,
  pointerEvents: "none",
  backdropFilter: "brightness(1.25)",
  WebkitBackdropFilter: "brightness(1.25)",
})

// A quarter-circle filler: transparent inside the highlight's curve, the dim colour outside it. Index order
// matches `holeCorners` (top left, top right, bottom left, bottom right).
const cornerFiller = (centre: string) =>
  css({
    position: "absolute",
    background: `radial-gradient(circle farthest-side at ${centre}, transparent calc(100% - 0.5px), ${DIM_COLOR} 100%)`,
    pointerEvents: "none",
  })
const cornerStyles = [
  cornerFiller("100% 100%"),
  cornerFiller("0 100%"),
  cornerFiller("100% 0"),
  cornerFiller("0 0"),
]

// Fills the overlay above the panels, the guide and Skip; its clicks never reach the root's tap handler.
const dialogLayerStyle = css({
  position: "absolute",
  inset: 0,
  pointerEvents: "auto",
})

const probeStyle = css({
  position: "absolute",
  top: `calc(env(safe-area-inset-top, 0px) + ${spacing.sm})`,
  right: `calc(env(safe-area-inset-right, 0px) + ${spacing.sm})`,
  bottom: `calc(env(safe-area-inset-bottom, 0px) + ${spacing.sm})`,
  left: `calc(env(safe-area-inset-left, 0px) + ${spacing.sm})`,
  visibility: "hidden",
  pointerEvents: "none",
})

// Placed by `translate3d` from the layout; its inline max-width is min(24rem, the safe box's width).
const guideSlotStyle = css({
  position: "absolute",
  top: 0,
  left: 0,
  width: "100%",
  boxSizing: "border-box",
  pointerEvents: "auto",
  willChange: "transform",
})

// Sized for touch (FR-047), opaque so nothing behind it shows through; placed by `translate3d`.
const skipButtonStyle = css({
  position: "absolute",
  top: 0,
  left: 0,
  minHeight: "2.75rem",
  padding: `0 ${spacing.lg}`,
  borderRadius: radius.md,
  background: colors.bgElevated,
  border: `0.125rem solid ${colors.gold}`,
  color: colors.text,
  fontSize: fontSize.md,
  fontWeight: 700,
  cursor: "pointer",
  touchAction: "manipulation",
  pointerEvents: "auto",
  willChange: "transform",
})

const unmeasuredStyle = css({
  visibility: "hidden",
})
