import { defineComponent, ref, onMounted } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useGameState } from "@/composables/useGameState"
import { StageCard } from "@/components/meta/StageCard"
import type { Difficulty } from "@/types/stages"
import { colors, fontSize, radius, spacing, transition } from "@/styles/tokens"

export const StageCarousel = defineComponent({
  name: "StageCarousel",
  setup() {
    const stageManager = useStageManager()
    const game = useGameState()
    const currentIndex = ref(0)

    onMounted(() => {
      const stages = stageManager.allStages
      let lastUnlockedIdx = 0
      for (let i = 0; i < stages.length; i++) {
        if (stageManager.isStageUnlocked(stages[i].id)) lastUnlockedIdx = i
      }
      currentIndex.value = lastUnlockedIdx
      stageManager.selectStage(stages[lastUnlockedIdx].id)
    })

    const goPrev = (): void => {
      if (currentIndex.value > 0) {
        currentIndex.value--
        const stage = stageManager.allStages[currentIndex.value]
        if (stageManager.isStageUnlocked(stage.id)) stageManager.selectStage(stage.id)
      }
    }

    const goNext = (): void => {
      if (currentIndex.value < stageManager.allStages.length - 1) {
        currentIndex.value++
        const stage = stageManager.allStages[currentIndex.value]
        if (stageManager.isStageUnlocked(stage.id)) stageManager.selectStage(stage.id)
      }
    }

    const handleDifficulty = (d: Difficulty): void => {
      stageManager.selectDifficulty(d)
    }

    return () => {
      const { allStages, selectedDifficulty } = stageManager
      const stage = allStages[currentIndex.value]
      const unlocked = stageManager.isStageUnlocked(stage.id)
      const canPrev = currentIndex.value > 0
      const canNext = currentIndex.value < allStages.length - 1

      return (
        <div class={wrapStyle}>
          <span class={sectionLabelStyle}>STAGE</span>

          <div class={rowStyle}>
            <button
              type="button"
              class={arrowBtnStyle(canPrev)}
              disabled={!canPrev}
              onClick={goPrev}
              aria-label="Previous stage"
            >
              ‹
            </button>

            <div class={cardWrapStyle}>
              <StageCard
                stage={stage}
                unlocked={unlocked}
                selectedDifficulty={selectedDifficulty.value}
                highestWave={game.state.highestWave}
                onDifficulty={handleDifficulty}
              />
            </div>

            <button
              type="button"
              class={arrowBtnStyle(canNext)}
              disabled={!canNext}
              onClick={goNext}
              aria-label="Next stage"
            >
              ›
            </button>
          </div>

          <div class={dotsRowStyle}>
            {allStages.map((s, i) => (
              <div
                key={s.id}
                class={dotStyle(i === currentIndex.value, stageManager.isStageUnlocked(s.id))}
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
})

const sectionLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 900,
  color: colors.textMuted,
  letterSpacing: "0.18em",
  textTransform: "uppercase",
})

const rowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
})

const cardWrapStyle = css({
  flex: 1,
  minWidth: 0,
})

const arrowBtnStyle = (enabled: boolean) =>
  css({
    flexShrink: 0,
    width: "36px",
    height: "36px",
    borderRadius: radius.md,
    background: enabled ? `rgba(36, 25, 15, 0.9)` : `rgba(20, 16, 10, 0.4)`,
    border: `1px solid ${enabled ? colors.borderStrong : colors.border}`,
    color: enabled ? colors.parchment : colors.textDim,
    fontSize: "22px",
    lineHeight: 1,
    cursor: enabled ? "pointer" : "not-allowed",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: `background ${transition.fast}, color ${transition.fast}`,
    "&:hover:not(:disabled)": {
      background: `rgba(212,165,72,0.15)`,
      color: colors.accent,
    },
  })

const dotsRowStyle = css({
  display: "flex",
  justifyContent: "center",
  gap: spacing.xs,
})

const dotStyle = (active: boolean, unlocked: boolean) =>
  css({
    width: active ? "16px" : "6px",
    height: "6px",
    borderRadius: radius.pill,
    background: active
      ? colors.accent
      : unlocked
        ? `rgba(212,165,72,0.35)`
        : `rgba(255,255,255,0.1)`,
    transition: `width ${transition.base}, background ${transition.base}`,
  })
