import { computed, defineComponent, type PropType } from "vue"
import { css } from "@emotion/css"
import type { StageConfig } from "@/types/stages"
import type { Difficulty } from "@/types/stages"
import { useGameState } from "@/composables/useGameState"
import { HERO_CONFIGS, heroXpFactor } from "@/data/heroes.config"
import { highestUnlockedStageNumber, materialFactor } from "@/data/materialDrops.rules"
import { formatStageTime } from "@/data/stageClock.rules"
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
    /** Feature 042: Hard opens only after a Normal win on this stage; locked by default. */
    hardUnlocked: {
      type: Boolean,
      default: false,
    },
    /** Feature 042: false in the stage picker, where the card shows no difficulty row. */
    showDifficulty: {
      type: Boolean,
      default: true,
    },
    /** Feature 042: the lobby card opens the stage picker on a tap. */
    openable: {
      type: Boolean,
      default: false,
    },
    /** This stage's best time at the selected difficulty in ms; 0 = none (feature 035). */
    bestStageTimeMs: {
      type: Number,
      default: 0,
    },
  },
  emits: {
    difficulty: (_d: Difficulty) => true,
    open: () => true,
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

    // Feature 014 (FR-010): one row per hero with a cleared mark and the share of XP the hero
    // would earn here. Same pure rule as the server's, computed here, not in render.
    const heroXpRows = computed(() =>
      props.unlocked
        ? HERO_CONFIGS.map((hero) => {
            const highestCleared = state.heroProgression[hero.id]?.highestClearedStage ?? 0
            return {
              id: hero.id,
              name: hero.name,
              cleared: highestCleared >= props.stage.stageNumber,
              percent: Math.round(heroXpFactor(props.stage.stageNumber, highestCleared) * 100),
            }
          })
        : []
    )

    const handleDifficulty = (event: MouseEvent, d: Difficulty): void => {
      // A difficulty tap never opens the picker, locked Hard included (feature 042).
      event.stopPropagation()
      // A locked Hard sends nothing (feature 042).
      if (d === "hard" && !props.hardUnlocked) return
      emit("difficulty", d)
    }

    const handleOpen = (): void => {
      if (props.openable) emit("open")
    }

    const handleKeydown = (event: KeyboardEvent): void => {
      if (!props.openable || event.target !== event.currentTarget) return
      if (event.key !== "Enter" && event.key !== " ") return
      event.preventDefault()
      emit("open")
    }

    return () => {
      const { stage, unlocked, bestStageTimeMs, hardUnlocked, showDifficulty, openable } = props
      // A card whose Hard is locked never shows Hard as the active choice.
      const selectedDifficulty =
        props.selectedDifficulty === "hard" && !hardUnlocked ? "normal" : props.selectedDifficulty
      return (
        <div
          class={cardStyle(unlocked, openable)}
          data-testid={`stage-card-${stage.id}`}
          role={openable ? "button" : undefined}
          tabindex={openable ? 0 : undefined}
          onClick={openable ? handleOpen : undefined}
          onKeydown={openable ? handleKeydown : undefined}
        >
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
                <span class={timePillStyle(unlocked)}>{formatStageTime(stage.stageLengthMs)}</span>
                {!unlocked && <span class={lockHintStyle}>{unlockHint()}</span>}
                {unlocked && bestStageTimeMs > 0 && (
                  <span class={timePillStyle(true)}>Best: {formatStageTime(bestStageTimeMs)}</span>
                )}
              </div>
              {materialDropsLabel.value !== "" && (
                <span class={materialFactorStyle} data-testid="stage-material-factor">
                  {materialDropsLabel.value}
                </span>
              )}
              {heroXpRows.value.map((row) => (
                <span class={heroXpRowStyle} key={row.id} data-testid={`stage-hero-xp-${row.id}`}>
                  <span>{row.name}</span>
                  {row.cleared && <span class={clearedMarkStyle}>✓</span>}
                  <span>XP {row.percent}%</span>
                </span>
              ))}
            </div>
          </div>

          {showDifficulty && (
            <div class={diffRowStyle(unlocked && selectedDifficulty !== undefined)}>
              {(["normal", "hard"] as Difficulty[]).map((d) => {
                const locked = d === "hard" && !hardUnlocked
                return (
                  <button
                    key={d}
                    type="button"
                    class={diffBtnStyle(selectedDifficulty === d, d === "hard", locked)}
                    disabled={!unlocked}
                    aria-pressed={selectedDifficulty === d ? "true" : "false"}
                    aria-disabled={locked ? "true" : undefined}
                    data-locked={locked ? "true" : undefined}
                    data-testid={`difficulty-${d}`}
                    onClick={(event: MouseEvent) => handleDifficulty(event, d)}
                  >
                    {d === "normal" ? "⚔ Normal" : locked ? "🔒 Hard" : "💀 Hard"}
                  </button>
                )
              })}
            </div>
          )}
          {showDifficulty && unlocked && selectedDifficulty !== undefined && !hardUnlocked && (
            <span class={hardHintStyle} data-testid="hard-locked-hint">
              Win on Normal first
            </span>
          )}
          {openable && (
            <span class={changeHintStyle} data-testid="stage-change-hint">
              Change stage ›
            </span>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const cardStyle = (unlocked: boolean, openable: boolean) =>
  css({
    cursor: openable ? "pointer" : "default",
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

const timePillStyle = (unlocked: boolean) =>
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

const heroXpRowStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.xs,
  fontSize: fontSize.xs,
  color: colors.textDim,
})

const clearedMarkStyle = css({
  color: colors.accent,
  fontWeight: 700,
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

const changeHintStyle = css({
  alignSelf: "flex-end",
  fontSize: fontSize.xs,
  color: colors.accent,
  fontWeight: 600,
  letterSpacing: "0.06em",
})

const hardHintStyle = css({
  fontSize: fontSize.xs,
  color: colors.textDim,
  fontStyle: "italic",
  opacity: 0.8,
})

const diffBtnStyle = (active: boolean, isDanger: boolean, locked: boolean) =>
  css({
    flex: 1,
    minHeight: "2.75rem",
    opacity: locked ? 0.55 : 1,
    padding: `${spacing.sm} ${spacing.md}`,
    borderRadius: radius.md,
    fontSize: fontSize.sm,
    fontWeight: 700,
    letterSpacing: "0.06em",
    cursor: locked ? "not-allowed" : "pointer",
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
