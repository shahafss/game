import { defineComponent, ref, onMounted, onUnmounted, nextTick, type PropType } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useGameState } from "@/composables/useGameState"
import { StageCard } from "@/components/meta/StageCard"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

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

    // ── Init: jump to last unlocked stage ───────────────────────────────────

    onMounted(async () => {
      const stages = stageManager.allStages
      let lastUnlockedIdx = 0
      for (let i = 0; i < stages.length; i++) {
        if (stageManager.isStageUnlocked(stages[i].id)) lastUnlockedIdx = i
      }
      currentIndex.value = lastUnlockedIdx
      stageManager.selectStage(stages[lastUnlockedIdx].id)
      props.onViewedStageChange?.(stages[lastUnlockedIdx].id)
      await nextTick()
      scrollToCard(lastUnlockedIdx, "instant")
    })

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
      stageManager.selectDifficulty(d)
    }

    // ── Scroll listener → keep currentIndex in sync ─────────────────────────

    let scrollRaf: number | null = null

    const handleScroll = (): void => {
      if (scrollRaf !== null) cancelAnimationFrame(scrollRaf)
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = null
        const track = scrollTrackRef.value
        if (!track) return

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

        if (closestIdx !== currentIndex.value) {
          currentIndex.value = closestIdx
          const stage = stageManager.allStages[closestIdx]
          if (stageManager.isStageUnlocked(stage.id)) stageManager.selectStage(stage.id)
          props.onViewedStageChange?.(stage.id)
        }
      })
    }

    onUnmounted(() => {
      if (scrollRaf !== null) cancelAnimationFrame(scrollRaf)
    })

    // ── Render ──────────────────────────────────────────────────────────────

    return () => {
      const { allStages, selectedDifficulty } = stageManager
      const canPrev = currentIndex.value > 0
      const canNext = currentIndex.value < allStages.length - 1

      return (
        <div class={wrapStyle} data-component="stage-carousel">
          {/* Track + overlay arrows */}
          <div class={trackWrapStyle}>
            <div
              ref={scrollTrackRef}
              class={scrollTrackStyle}
              onScroll={handleScroll}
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
                    highestWave={game.state.highestWave}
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

          {/* Dot indicators — clickable */}
          <div class={dotsRowStyle}>
            {allStages.map((s, i) => (
              <div
                key={s.id}
                class={dotStyle(i === currentIndex.value, stageManager.isStageUnlocked(s.id))}
                role="button"
                tabindex={0}
                aria-label={`Go to stage ${i + 1}`}
                onClick={() => scrollToCard(i)}
              />
            ))}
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
  touchAction: "pan-x",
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
