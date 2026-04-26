import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useRunSession } from "@/composables/useRunSession"
import { useBridge } from "@/composables/useBridge"
import { useGameState } from "@/composables/useGameState"
import { StageCard } from "@/components/meta/StageCard"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens"

export const HomeView = defineComponent({
  name: "HomeView",
  setup() {
    const stageManager = useStageManager()
    const runSession = useRunSession()
    const bridge = useBridge()
    const game = useGameState()

    const handleSelectStage = (id: StageId): void => {
      stageManager.selectStage(id)
    }

    const handleDifficulty = (d: Difficulty): void => {
      stageManager.selectDifficulty(d)
    }

    const handleStartBattle = (): void => {
      if (!stageManager.canStartRun.value) return
      runSession.startRun()
      bridge.emit({
        type: "cmd:start-run",
        stageId: stageManager.selectedStage.value,
        difficulty: stageManager.selectedDifficulty.value,
      })
    }

    return () => {
      const { allStages, selectedStage, selectedDifficulty, canStartRun } = stageManager
      const highestWave = game.state.highestWave

      return (
        <div class={containerStyle}>
          {/* ── Header ── */}
          <div class={headerStyle}>
            <div class={titleBlockStyle}>
              <h1 class={titleStyle}>Select Stage</h1>
              {highestWave > 0 && <span class={recordPillStyle}>Best: Wave {highestWave}</span>}
            </div>
          </div>

          {/* ── Hero Selector ── */}
          <HeroSelectCarousel />

          {/* ── Stage Picker ── */}
          <div class={stageListStyle}>
            {allStages.map((stage) => (
              <StageCard
                key={stage.id}
                stage={stage}
                unlocked={stageManager.isStageUnlocked(stage.id)}
                selected={selectedStage.value === stage.id}
                onSelect={handleSelectStage}
              />
            ))}
          </div>

          {/* ── Difficulty Toggle ── */}
          <div class={difficultyBlockStyle}>
            <span class={difficultyLabelStyle}>Difficulty</span>
            <div class={toggleGroupStyle}>
              {(["normal", "hard"] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  class={toggleBtnStyle(selectedDifficulty.value === d, d === "hard")}
                  onClick={() => handleDifficulty(d)}
                >
                  {d === "normal" ? "⚔ Normal" : "💀 Hard"}
                </button>
              ))}
            </div>
          </div>

          {/* ── Start Battle CTA ── */}
          <button
            type="button"
            class={startBtnStyle(canStartRun.value)}
            disabled={!canStartRun.value}
            onClick={handleStartBattle}
          >
            <span class={startBtnIconStyle}>⚔</span>
            START BATTLE
          </button>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.lg,
  padding: `${spacing.lg} ${spacing.lg} calc(env(safe-area-inset-bottom, 0px) + 90px)`,
  overflowY: "auto",
  height: "100%",
  boxSizing: "border-box",
})

const headerStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  paddingTop: spacing.xl,
})

const titleBlockStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.md,
})

const titleStyle = css({
  margin: 0,
  fontSize: fontSize.xl,
  fontWeight: 900,
  color: colors.parchment,
  letterSpacing: "0.04em",
  textShadow: `0 2px 12px rgba(212,165,72,0.3)`,
})

const recordPillStyle = css({
  padding: `${spacing.xxs} ${spacing.md}`,
  background: `rgba(212,165,72,0.15)`,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.pill,
  fontSize: fontSize.xs,
  color: colors.accent,
  fontWeight: 700,
  letterSpacing: "0.06em",
})

const stageListStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
})

const difficultyBlockStyle = css({
  display: "flex",
  alignItems: "center",
  gap: spacing.md,
  padding: spacing.md,
  background: `rgba(20, 16, 10, 0.6)`,
  border: `1px solid ${colors.border}`,
  borderRadius: radius.lg,
})

const difficultyLabelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 700,
  color: colors.textMuted,
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  whiteSpace: "nowrap",
})

const toggleGroupStyle = css({
  display: "flex",
  gap: spacing.xs,
  flex: 1,
})

const toggleBtnStyle = (active: boolean, isDanger: boolean) =>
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
      ? `1px solid ${isDanger ? "#a01b1b" : colors.borderStrong}`
      : `1px solid ${colors.border}`,
    color: active ? (isDanger ? "#ffaaaa" : colors.text) : colors.textMuted,
    boxShadow: active && isDanger ? `0 0 12px rgba(160,27,27,0.4)` : "none",
  })

const startBtnStyle = (enabled: boolean) =>
  css({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    width: "100%",
    padding: `${spacing.lg} ${spacing.xxl}`,
    background: enabled ? `linear-gradient(135deg, #8b4f10, ${colors.gold})` : `rgba(50,40,30,0.4)`,
    border: `2px solid ${enabled ? colors.gold : colors.border}`,
    borderRadius: radius.xl,
    fontSize: fontSize.lg,
    fontWeight: 900,
    letterSpacing: "0.15em",
    textTransform: "uppercase",
    color: enabled ? colors.stoneDark : colors.textDim,
    cursor: enabled ? "pointer" : "not-allowed",
    boxShadow: enabled ? shadow.glow("rgba(212,165,72,0.5)") : "none",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
    "&:hover:not(:disabled)": {
      transform: "translateY(-3px)",
      boxShadow: shadow.glow("rgba(212,165,72,0.7)"),
    },
    "&:active:not(:disabled)": {
      transform: "translateY(0)",
    },
  })

const startBtnIconStyle = css({
  fontSize: fontSize.xl,
})
