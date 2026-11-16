import { defineComponent, ref, onMounted, onUnmounted, nextTick, watch, type PropType } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { PlayerActionNotice } from "@/components/meta/PlayerActionNotice"
import { StageCard } from "@/components/meta/StageCard"
import { StageJumpBar } from "@/components/meta/StageJumpBar"
import { bestStageTimeFor } from "@/data/bestStageTimes.rules"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

/** How many dots the carousel shows: the previous, the current and the next stage (T040). */
const DOT_WINDOW_SIZE = 3

/** First stage index of the dot window: centred on the current stage, shifted in at the ends. */
const dotWindowStart = (currentIndex: number, stageCount: number): number =>
  Math.max(0, Math.min(currentIndex - 1, stageCount - DOT_WINDOW_SIZE))

export const StageCarousel = defineComponent({
  name: "StageCarousel",
  props: {
    /** Called on mount and whenever the visible card changes, for locked and unlocked stages. */
    onViewedStageChange: {
      type: Function as PropType<(stageId: StageId) => void>,
      default: undefined,
    },
  },
  setup(props) {
    const stageManager = useStageManager()
    const game = useGameState()
    const actions = usePlayerActions()
    const currentIndex = ref(0)
    const scrollTrackRef = ref<HTMLElement | null>(null)

    // ── Programmatic scroll ─────────────────────────────────────────────────

    const scrollToCard = (idx: number, behavior: ScrollBehavior = "smooth"): void => {
      const track = scrollTrackRef.value
      if (!track) return
      const card = track.children[idx] as HTMLElement | undefined
      if (!card) return
      const scrollLeft = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2
      track.scrollTo({ left: Math.max(0, scrollLeft), behavior })
    }

    // ── Show the player's selected stage ────────────────────────────────────
    // The carousel only reads the selection: on mount, and whenever the state becomes ready or the
    // selection changes without a scroll (a refused request going back, a fresh state). It sends
    // a request only for the player's own scroll or tap (below).

    const selectedStageIndex = (): number =>
      Math.max(
        0,
        stageManager.allStages.findIndex((stage) => stage.id === game.state.selectedStage)
      )

    const showSelectedStage = (behavior: ScrollBehavior): void => {
      const index = selectedStageIndex()
      currentIndex.value = index
      props.onViewedStageChange?.(stageManager.allStages[index].id)
      scrollToCard(index, behavior)
    }

    onMounted(async () => {
      const index = selectedStageIndex()
      currentIndex.value = index
      props.onViewedStageChange?.(stageManager.allStages[index].id)
      await nextTick()
      scrollToCard(index, "instant")
    })

    const stopWatchingSelection = watch(
      () =>
        [game.isReady.value, game.state.selectedStage, game.runElsewhere.value] as const,
      () => {
        // While view-only, selection changes are ignored; the carousel returns to the server's
        // stage when the lobby becomes usable (this watch also tracks the flag).
        if (game.runElsewhere.value) return
        if (selectedStageIndex() === currentIndex.value) return
        // Instant, like the first jump on mount: a smooth scroll raises scroll events at the
        // starting card first, and a stalled main thread would settle (and select) it.
        showSelectedStage("instant")
      }
    )
    onUnmounted(stopWatchingSelection)

    // ── Jump bar ────────────────────────────────────────────────────────────
    // Instant, so a jump across many cards lands on the target in one step and never settles on a
    // card in between (see the note at showSelectedStage). The viewed card follows at once; the
    // selection is sent when the scroll settles, and only for an unlocked stage.

    const scrollToStage = (stageId: StageId): void => {
      const index = stageManager.allStages.findIndex((stage) => stage.id === stageId)
      if (index < 0) return
      viewCard(index)
      scrollToCard(index, "instant")
    }

    // ── Arrow handlers ──────────────────────────────────────────────────────

    const goPrev = (): void => {
      if (currentIndex.value > 0) scrollToCard(currentIndex.value - 1)
    }

    const goNext = (): void => {
      if (currentIndex.value < stageManager.allStages.length - 1) {
        scrollToCard(currentIndex.value + 1)
      }
    }

    const handleDifficulty = (d: Difficulty): void => {
      void stageManager.selectDifficulty(d)
    }

    // ── Scroll listener → keep currentIndex in sync, select once the scroll settles ──────────
    // Every scroll event updates the viewed card. A request goes out only when the scroll has
    // settled (`scrollend`, or no scroll event for SCROLL_SETTLE_MS), and only for the card it
    // settled on: a swipe across several cards sends one request, and the carousel's own scroll to
    // the selected stage settles on the selection, which `select()` sends nothing for.

    const SCROLL_SETTLE_MS = 150
    let scrollRaf: number | null = null
    let settleTimer: ReturnType<typeof setTimeout> | null = null

    const closestCardIndex = (): number | null => {
      const track = scrollTrackRef.value
      if (!track) return null

      const containerCenter = track.scrollLeft + track.clientWidth / 2
      let closestIdx = 0
      let closestDist = Infinity
      Array.from(track.children).forEach((child, i) => {
        const el = child as HTMLElement
        const cardCenter = el.offsetLeft + el.offsetWidth / 2
        const dist = Math.abs(containerCenter - cardCenter)
        if (dist < closestDist) {
          closestDist = dist
          closestIdx = i
        }
      })
      return closestIdx
    }

    const viewCard = (index: number): void => {
      if (index === currentIndex.value) return
      currentIndex.value = index
      props.onViewedStageChange?.(stageManager.allStages[index].id)
    }

    const cancelSettleTimer = (): void => {
      if (settleTimer === null) return
      clearTimeout(settleTimer)
      settleTimer = null
    }

    const settleScroll = async (): Promise<void> => {
      cancelSettleTimer()
      const index = closestCardIndex()
      if (index === null) return
      viewCard(index)
      // While view-only the carousel browses silently: no request and no message, the banner is the
      // only notice (user decision 2026-10-18).
      if (game.runElsewhere.value) return
      const outcome = await stageManager.selectStage(stageManager.allStages[index].id)
      // View-only began while the request was out: outcomes are ignored (user decision A).
      if (game.runElsewhere.value) return
      // `null` is a locked stage: looking at it is not a refusal. Any other refusal puts the
      // carousel back on the server's stage.
      if (outcome === null || outcome.ok) return
      if (selectedStageIndex() === currentIndex.value) return
      showSelectedStage("instant")
    }

    const handleScroll = (): void => {
      cancelSettleTimer()
      settleTimer = setTimeout(() => void settleScroll(), SCROLL_SETTLE_MS)
      if (scrollRaf !== null) cancelAnimationFrame(scrollRaf)
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = null
        const index = closestCardIndex()
        if (index !== null) viewCard(index)
      })
    }

    onUnmounted(() => {
      cancelSettleTimer()
      if (scrollRaf !== null) cancelAnimationFrame(scrollRaf)
    })

    // ── Render ──────────────────────────────────────────────────────────────

    return () => {
      const { allStages, selectedDifficulty } = stageManager
      const canPrev = currentIndex.value > 0
      const canNext = currentIndex.value < allStages.length - 1
      const dotStart = dotWindowStart(currentIndex.value, allStages.length)
      const dotStages = allStages.slice(dotStart, dotStart + DOT_WINDOW_SIZE)

      return (
        <div
          class={wrapStyle}
          data-component="stage-carousel"
          data-pending={actions.isPending("stage")}
        >
          <StageJumpBar
            frontierStageId={stageManager.frontierStageId.value}
            blocks={stageManager.stageBlocks.value}
            viewedStageId={allStages[currentIndex.value].id}
            onJump={scrollToStage}
          />

          {/* Track + overlay arrows */}
          <div class={trackWrapStyle}>
            <div
              ref={scrollTrackRef}
              class={scrollTrackStyle}
              onScroll={handleScroll}
              onScrollend={() => void settleScroll()}
              data-component="scroll-track"
            >
              {allStages.map((stage, i) => (
                <div
                  key={stage.id}
                  class={snapItemStyle}
                  data-card-index={i}
                  data-component="snap-item"
                >
                  <StageCard
                    stage={stage}
                    unlocked={stageManager.isStageUnlocked(stage.id)}
                    selectedDifficulty={selectedDifficulty.value}
                    bestStageTimeMs={bestStageTimeFor(
                      game.state.bestStageTimes,
                      stage.id,
                      selectedDifficulty.value
                    )}
                    onDifficulty={handleDifficulty}
                  />
                </div>
              ))}
            </div>

            {/* Overlay arrows — hidden on touch devices via CSS */}
            <button
              type="button"
              class={arrowBtnStyle("left", canPrev)}
              disabled={!canPrev}
              onClick={goPrev}
              aria-label="Previous stage"
            >
              ‹
            </button>
            <button
              type="button"
              class={arrowBtnStyle("right", canNext)}
              disabled={!canNext}
              onClick={goNext}
              aria-label="Next stage"
            >
              ›
            </button>
          </div>

          <PlayerActionNotice scope="stage" />

          {/* Dot indicators — clickable */}
          <div class={dotsRowStyle}>
            {dotStages.map((s, offset) => {
              const stageIndex = dotStart + offset
              return (
                <div
                  key={s.id}
                  class={dotStyle(
                    stageIndex === currentIndex.value,
                    stageManager.isStageUnlocked(s.id)
                  )}
                  role="button"
                  tabindex={0}
                  aria-label={`Go to stage ${stageIndex + 1}`}
                  data-component="stage-dot"
                  onClick={() => scrollToCard(stageIndex)}
                />
              )
            })}
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const wrapStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  width: "100%",
})

const trackWrapStyle = css({
  position: "relative",
  width: "100%",
})

const scrollTrackStyle = css({
  display: "flex",
  overflowX: "auto",
  overflowY: "hidden",
  scrollSnapType: "x mandatory",
  scrollBehavior: "smooth",
  scrollbarWidth: "none",
  touchAction: "pan-x pan-y",
  "&::-webkit-scrollbar": {
    display: "none",
  },
})

const snapItemStyle = css({
  scrollSnapAlign: "center",
  flexShrink: 0,
  width: "100%",
})

const arrowBtnStyle = (side: "left" | "right", enabled: boolean) =>
  css({
    position: "absolute",
    top: "50%",
    [side]: spacing.xs,
    transform: "translateY(-50%)",
    zIndex: 1,
    width: spacing.xxl,
    height: spacing.xxl,
    borderRadius: radius.md,
    background: enabled ? `rgba(20, 14, 8, 0.82)` : `rgba(20, 14, 8, 0.4)`,
    border: `0.125rem solid ${enabled ? colors.borderStrong : colors.border}`,
    color: enabled ? colors.parchment : colors.textDim,
    fontSize: fontSize.xl,
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backdropFilter: "blur(0.25rem)",
    transition: `background ${transition.fast}, color ${transition.fast}, opacity ${transition.fast}`,
    opacity: enabled ? 1 : 0.35,
    "&:hover:not(:disabled)": {
      background: `rgba(212,165,72,0.2)`,
      color: colors.accent,
    },
    "@media (hover: none) and (pointer: coarse)": {
      display: "none",
    },
  })

const dotsRowStyle = css({
  display: "flex",
  justifyContent: "center",
  gap: spacing.xs,
})

const dotStyle = (active: boolean, unlocked: boolean) =>
  css({
    width: active ? spacing.lg : "0.375rem",
    height: "0.375rem",
    borderRadius: radius.pill,
    cursor: "pointer",
    background: active
      ? colors.accent
      : unlocked
        ? `rgba(212,165,72,0.35)`
        : `rgba(255,255,255,0.1)`,
    transition: `width ${transition.base}, background ${transition.base}`,
  })
