import { computed, defineComponent, type PropType } from "vue"
import { css } from "@emotion/css"
import type { StageConfig } from "@/types/stages"
import type { Difficulty } from "@/types/stages"
import { useGameState } from "@/composables/useGameState"
import { highestUnlockedStageNumber, materialFactor } from "@/data/materialDrops.rules"
import { STAGES, stageNumberOf } from "@/data/stages.config"
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens"

export const StageCard = defineComponent({
  name: "StageCard",
  props: {
    stage: {
      type: Object as PropType<StageConfig>,
      required: true,
    },
    unlocked: {
      type: Boolean,
      default: false,
    },
    selectedDifficulty: {
      type: String as PropType<Difficulty>,
      default: undefined,
    },
    highestWave: {
      type: Number,
      default: 0,
    },
  },
  emits: {
    difficulty: (_d: Difficulty) => true,
  },
  setup(props, { emit }) {
    const unlockHint = (): string => {
      // Feature 013 (FR-003): a stage opens by clearing the one before it.
      const previousStage = STAGES[props.stage.stageNumber - 2]
      return previousStage ? `Clear ${previousStage.name}` : ""
    }

    // Feature 012 (FR-005c): an unlocked stage far below the best unlocked one keeps only part of
    // the material drops. Computed here, not in render; empty at 100% and on locked stages.
    const { state } = useGameState()
    const materialDropsLabel = computed((): string => {
      if (!props.unlocked) return ""
      const factor = materialFactor(
        stageNumberOf(props.stage.id),
        highestUnlockedStageNumber(state.unlockedStages)
      )
      return factor < 1 ? `Material drops ${Math.round(factor * 100)}%` : ""
    })

    const handleDifficulty = (d: Difficulty): void => {
      emit("difficulty", d)
    }

    return () => {
      const { stage, unlocked, selectedDifficulty, highestWave } = props
      return (
        <div class={cardStyle(unlocked)} data-testid={`stage-card-${stage.id}`}>
          <div class={topRowStyle}>
            <div class={thumbnailStyle(unlocked)}>
              {unlocked ? (
                <span class={thumbnailIconStyle}>⚔</span>
              ) : (
                <span class={thumbnailIconStyle}>🔒</span>
              )}
            </div>

            <div class={infoStyle}>
              <span class={stageNumberStyle}>Stage {stage.stageNumber}</span>
              <span class={nameStyle(unlocked)}>{stage.name}</span>
              <span class={descStyle}>{stage.description}</span>

              <div class={metaRowStyle}>
                <span class={wavePillStyle(unlocked)}>{stage.waveCount} Waves</span>
                {!unlocked && <span class={lockHintStyle}>{unlockHint()}</span>}
                {unlocked && highestWave > 0 && (
                  <span class={wavePillStyle(true)}>Best: Wave {highestWave}</span>
                )}
              </div>
              {materialDropsLabel.value !== "" && (
                <span class={materialFactorStyle} data-testid="stage-material-factor">
                  {materialDropsLabel.value}
                </span>
              )}
            </div>
          </div>

          <div class={diffRowStyle(unlocked && selectedDifficulty !== undefined)}>
            {(["normal", "hard"] as Difficulty[]).map((d) => (
              <button
                key={d}
                type="button"
                class={diffBtnStyle(selectedDifficulty === d, d === "hard")}
                disabled={!unlocked}
                onClick={() => handleDifficulty(d)}
              >
                {d === "normal" ? "⚔ Normal" : "💀 Hard"}
              </button>
            ))}
          </div>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const cardStyle = (unlocked: boolean) =>
  css({
    display: "flex",
    flexDirection: "column",
    gap: spacing.sm,
    width: "100%",
    padding: spacing.md,
    background: unlocked
      ? `linear-gradient(135deg, rgba(212,165,72,0.12), rgba(212,165,72,0.04))`
      : `rgba(20, 16, 10, 0.6)`,
    border: `0.125rem solid ${unlocked ? colors.borderStrong : colors.border}`,
    borderRadius: radius.lg,
    opacity: unlocked ? 1 : 0.6,
    boxShadow: unlocked ? shadow.glow(colors.accentSoft) : "none",
    boxSizing: "border-box",
  })

const topRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.md,
})

const thumbnailStyle = (unlocked: boolean) =>
  css({
    flexShrink: 0,
    width: spacing.xxxl,
    height: spacing.xxxl,
    borderRadius: radius.md,
    background: unlocked
      ? `linear-gradient(135deg, rgba(212,165,72,0.3), rgba(100,70,30,0.4))`
      : `rgba(50,40,30,0.5)`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: `0.125rem solid ${unlocked ? colors.borderStrong : colors.border}`,
  })

const thumbnailIconStyle = css({
  fontSize: fontSize.xl,
})

const infoStyle = css({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  gap: spacing.xxs,
  minWidth: 0,
})

const nameStyle = (unlocked: boolean) =>
  css({
    fontSize: fontSize.md,
    fontWeight: 700,
    color: unlocked ? colors.text : colors.textMuted,
    lineHeight: 1.2,
  })

const stageNumberStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
})

const descStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  lineHeight: 1.4,
  overflow: "hidden",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
})

const metaRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.sm,
  marginTop: spacing.xxs,
})

const wavePillStyle = (unlocked: boolean) =>
  css({
    padding: `${spacing.xxs} ${spacing.sm}`,
    background: unlocked ? `rgba(212,165,72,0.15)` : `rgba(100,90,70,0.2)`,
    border: `0.125rem solid ${unlocked ? colors.border : "transparent"}`,
    borderRadius: radius.pill,
    fontSize: fontSize.xs,
    color: unlocked ? colors.accent : colors.textDim,
    fontWeight: 600,
    letterSpacing: "0.06em",
  })

const materialFactorStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  fontStyle: "italic",
})

const lockHintStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  fontStyle: "italic",
})

const diffRowStyle = (visible: boolean) =>
  css({
    display: "flex",
    gap: spacing.xs,
    opacity: visible ? 1 : 0,
    pointerEvents: visible ? "auto" : "none",
    transition: `opacity ${transition.base}`,
  })

const diffBtnStyle = (active: boolean, isDanger: boolean) =>
  css({
    flex: 1,
    padding: `${spacing.sm} ${spacing.md}`,
    borderRadius: radius.md,
    fontSize: fontSize.sm,
    fontWeight: 700,
    letterSpacing: "0.06em",
    cursor: "pointer",
    transition: `background ${transition.fast}, color ${transition.fast}`,
    background: active
      ? isDanger
        ? `linear-gradient(135deg, #6b0f0f, #a01b1b)`
        : `linear-gradient(135deg, rgba(212,165,72,0.3), rgba(212,165,72,0.1))`
      : `rgba(36, 25, 15, 0.6)`,
    border: active
      ? `0.125rem solid ${isDanger ? "#a01b1b" : colors.borderStrong}`
      : `0.125rem solid ${colors.border}`,
    color: active ? (isDanger ? "#ffaaaa" : colors.text) : colors.textMuted,
    boxShadow: active && isDanger ? "0 0 0.75rem rgba(160,27,27,0.4)" : "none",
  })
