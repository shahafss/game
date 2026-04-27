import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { useStageManager } from "@/composables/useStageManager"
import { useRunSession } from "@/composables/useRunSession"
import { useBridge } from "@/composables/useBridge"
import { HeroSelectCarousel } from "@/components/meta/HeroSelectCarousel"
import { StageCarousel } from "@/components/meta/StageCarousel"
import { colors, fontSize, radius, shadow, spacing, transition } from "@/styles/tokens"

export const HomeView = defineComponent({
  name: "HomeView",
  setup() {
    const stageManager = useStageManager()
    const runSession = useRunSession()
    const bridge = useBridge()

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
      const { canStartRun } = stageManager

      return (
        <div class={containerStyle}>
          <HeroSelectCarousel />

          <StageCarousel />

          <div class={startWrapStyle}>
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
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const containerStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: spacing.md,
  padding: `${spacing.md} ${spacing.md}`,
  height: "100%",
  boxSizing: "border-box",
  overflow: "hidden",
})

const startWrapStyle = css({
  display: "flex",
  justifyContent: "center",
  marginTop: "auto",
  paddingBottom: spacing.sm,
})

const startBtnStyle = (enabled: boolean) =>
  css({
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: `${spacing.md} ${spacing.xxl}`,
    background: enabled ? `linear-gradient(135deg, #8b4f10, ${colors.gold})` : `rgba(50,40,30,0.4)`,
    border: `2px solid ${enabled ? colors.gold : colors.border}`,
    borderRadius: radius.xl,
    fontSize: fontSize.md,
    fontWeight: 900,
    letterSpacing: "0.15em",
    textTransform: "uppercase",
    color: enabled ? colors.stoneDark : colors.textDim,
    cursor: enabled ? "pointer" : "not-allowed",
    boxShadow: enabled ? shadow.glow("rgba(212,165,72,0.5)") : "none",
    transition: `transform ${transition.fast}, box-shadow ${transition.fast}`,
    minWidth: "200px",
    "&:hover:not(:disabled)": {
      transform: "translateY(-2px)",
      boxShadow: shadow.glow("rgba(212,165,72,0.7)"),
    },
    "&:active:not(:disabled)": {
      transform: "translateY(0)",
    },
  })

const startBtnIconStyle = css({
  fontSize: fontSize.lg,
})
